import { appendFile, mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import {
  LOG_BACKUPS,
  LOG_MAX_BYTES,
  LOG_VIEW_BYTES
} from '@shared/constants';
import {
  logArchivePaths,
  logLimitBytes,
  resolveLogTarget
} from '@shared/logic';
import type {
  ActionButton,
  LogAppendEvent,
  LogClearResult,
  LogFileInfo,
  LogReadResult
} from '@shared/types';

export interface RollingWriterOptions {
  maxBytes?: number;
  backups?: number;
}

/**
 * Size-based rolling file writer.
 *
 * Invariants:
 *  - the active file never exceeds maxBytes (default 5 MB)
 *  - each rotated file (.1 … .n) never exceeds maxBytes
 *  - writes are serialised per file, and a single huge chunk is split across
 *    rotated files instead of overflowing one file
 */
export class RollingFileWriter {
  maxBytes: number;
  readonly backups: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    readonly filePath: string,
    options: RollingWriterOptions = {}
  ) {
    this.maxBytes = Math.max(1, options.maxBytes ?? LOG_MAX_BYTES);
    this.backups = Math.max(0, options.backups ?? LOG_BACKUPS);
  }

  append(text: string | Buffer): Promise<void> {
    const data = typeof text === 'string' ? Buffer.from(text, 'utf8') : text;
    if (data.length === 0) return this.queue;
    const task = this.queue.then(() => this.writeChunk(data));
    // Keep the queue alive even if one write failed.
    this.queue = task.catch(() => undefined);
    return task;
  }

  /** Resolves once every queued write has settled. */
  async drain(): Promise<void> {
    await this.queue.catch(() => undefined);
  }

  private async writeChunk(data: Buffer): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    let size = await this.currentSize();
    let offset = 0;

    while (offset < data.length) {
      if (size >= this.maxBytes) {
        await this.rotate();
        size = 0;
      }
      const room = this.maxBytes - size;
      const end = Math.min(data.length, offset + room);
      const part = data.subarray(offset, end);
      await appendFile(this.filePath, part);
      size += part.length;
      offset = end;

      if (size >= this.maxBytes && offset < data.length) {
        await this.rotate();
        size = 0;
      }
    }
  }

  private async currentSize(): Promise<number> {
    try {
      return (await stat(this.filePath)).size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
      throw error;
    }
  }

  /** active -> .1 -> .2 -> ... -> .n (oldest discarded). */
  async rotate(): Promise<void> {
    if (this.backups === 0) {
      await rm(this.filePath, { force: true });
      return;
    }
    await rm(`${this.filePath}.${this.backups}`, { force: true });
    for (let index = this.backups - 1; index >= 1; index -= 1) {
      await this.renameIfExists(`${this.filePath}.${index}`, `${this.filePath}.${index + 1}`);
    }
    await this.renameIfExists(this.filePath, `${this.filePath}.1`);
  }

  private async renameIfExists(from: string, to: string): Promise<void> {
    try {
      await rm(to, { force: true });
      await rename(from, to);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

/**
 * Decodes a mixed Windows stream line by line. Lines are valid UTF-8 for most
 * modern CLIs, while cmd.exe built-ins on Chinese Windows emit GBK/GB18030.
 */
export class StreamDecoder {
  private pending: Buffer = Buffer.alloc(0);
  private preferred: 'utf-8' | 'gb18030' = 'utf-8';
  private readonly maxPending = 64 * 1024;

  constructor(private readonly onText: (text: string) => void) {}

  push(chunk: Buffer | string): void {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    if (buffer.length === 0) return;
    this.pending = this.pending.length === 0 ? buffer : Buffer.concat([this.pending, buffer]);

    let start = 0;
    for (let index = 0; index < this.pending.length; index += 1) {
      const byte = this.pending[index];
      if (byte === 0x0a) {
        this.emit(this.pending.subarray(start, index + 1));
        start = index + 1;
      } else if (byte === 0x0d) {
        if (index + 1 === this.pending.length) break; // might be the first half of CRLF
        if (this.pending[index + 1] === 0x0a) {
          this.emit(this.pending.subarray(start, index + 2));
          index += 1;
        } else {
          this.emit(this.pending.subarray(start, index + 1));
        }
        start = index + 1;
      }
    }

    if (start > 0) this.pending = this.pending.subarray(start);

    // A never-ending line (progress bars, binary noise) must not grow forever.
    if (this.pending.length > this.maxPending) {
      const splitAt = this.findBoundary(this.pending, this.maxPending);
      this.emit(this.pending.subarray(0, splitAt));
      this.pending = this.pending.subarray(splitAt);
    }
  }

  end(): void {
    if (this.pending.length > 0) {
      this.emit(this.pending);
      this.pending = Buffer.alloc(0);
    }
  }

  private findBoundary(buffer: Buffer, limit: number): number {
    // Step back over continuation bytes of a UTF-8 sequence (up to 3 bytes).
    let splitAt = Math.min(limit, buffer.length);
    let back = 0;
    while (splitAt > 0 && back < 3 && (buffer[splitAt - 1] & 0xc0) === 0x80) {
      splitAt -= 1;
      back += 1;
    }
    if (splitAt > 0 && back > 0) {
      // If a lead byte precedes those continuation bytes, include it next time.
      const lead = buffer[splitAt - 1];
      if ((lead & 0xc0) === 0xc0) splitAt -= 1;
    }
    return Math.max(1, splitAt);
  }

  private emit(buffer: Buffer): void {
    if (buffer.length === 0) return;
    this.onText(decodeBuffer(buffer, this.preferred, (used) => {
      this.preferred = used;
    }));
  }
}

function isAscii(buffer: Buffer): boolean {
  for (let index = 0; index < buffer.length; index += 1) {
    if (buffer[index] > 0x7f) return false;
  }
  return true;
}

function decodeBuffer(
  buffer: Buffer,
  preferred: 'utf-8' | 'gb18030',
  onEncoding?: (encoding: 'utf-8' | 'gb18030') => void
): string {
  if (isAscii(buffer)) return buffer.toString('ascii');
  const order: Array<'utf-8' | 'gb18030'> =
    preferred === 'utf-8' ? ['utf-8', 'gb18030'] : ['gb18030', 'utf-8'];
  for (const encoding of order) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(buffer);
      onEncoding?.(encoding);
      return text;
    } catch {
      // try the next encoding
    }
  }
  return new TextDecoder('utf-8').decode(buffer);
}

export type LogBroadcaster = (event: LogAppendEvent) => void;

/** Owns rolling writers for every action button and exposes log reads. */
export class LogService {
  private readonly writers = new Map<string, RollingFileWriter>();
  private readonly fixedMaxBytes: number | null;

  constructor(
    private readonly broadcast: LogBroadcaster = () => undefined,
    maxBytes: number | null = null,
    private readonly backups: number = LOG_BACKUPS
  ) {
    // A fixed limit is used by unit tests; production instances follow each
    // button's logMaxMB setting (default 5 MB).
    this.fixedMaxBytes = maxBytes;
  }

  private effectiveMaxBytes(button: ActionButton): number {
    return this.fixedMaxBytes ?? logLimitBytes(button.logMaxMB);
  }

  private async writerFor(logPath: string, maxBytes: number): Promise<RollingFileWriter> {
    let writer = this.writers.get(logPath);
    if (!writer) {
      writer = new RollingFileWriter(logPath, {
        maxBytes,
        backups: this.backups
      });
      this.writers.set(logPath, writer);
    } else if (writer.maxBytes !== maxBytes) {
      await writer.drain();
      writer.maxBytes = maxBytes;
    }
    return writer;
  }

  async append(button: ActionButton, text: string): Promise<void> {
    if (!button.logEnabled) return;
    if (!text) return;
    const target = resolveLogTarget(button);
    if (!target.path) throw new Error('无法确定日志路径：请先填写工作目录');
    const writer = await this.writerFor(target.path, this.effectiveMaxBytes(button));
    await writer.append(text);
    this.broadcast({ buttonId: button.id, path: target.path, text, at: Date.now() });
  }

  async read(button: ActionButton): Promise<LogReadResult> {
    const target = resolveLogTarget(button);
    const activePath = target.path;
    const candidatePaths = [activePath, ...logArchivePaths(activePath)];
    const files: LogFileInfo[] = [];

    for (const candidate of candidatePaths) {
      try {
        const info = await stat(candidate);
        if (info.isFile()) {
          files.push({
            path: candidate,
            name: basename(candidate),
            size: info.size,
            updatedAt: info.mtimeMs
          });
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }

    let content = '';
    let truncated = false;
    const active = files.find((file) => file.path === activePath);
    if (active) {
      const handle = await open(activePath, 'r');
      try {
        const info = await handle.stat();
        const start = Math.max(0, info.size - LOG_VIEW_BYTES);
        const length = info.size - start;
        const buffer = Buffer.alloc(length);
        if (length > 0) await handle.read(buffer, 0, length, start);
        let slice = buffer;
        if (start > 0) {
          truncated = true;
          // Drop the partial first line so the view starts cleanly.
          const newline = buffer.indexOf(0x0a);
          slice = newline >= 0 && newline + 1 < buffer.length ? buffer.subarray(newline + 1) : Buffer.alloc(0);
        }
        content = decodeBuffer(slice, 'utf-8');
      } finally {
        await handle.close();
      }
    }

    const activeSize = files.find((file) => file.path === activePath)?.size ?? 0;
    return {
      buttonId: button.id,
      name: button.name,
      directory: target.directory,
      fileName: target.fileName,
      path: activePath,
      exists: files.length > 0,
      content,
      truncated,
      files,
      activeSize,
      totalSize: files.reduce((sum, file) => sum + file.size, 0),
      maxBytes: this.effectiveMaxBytes(button),
      backups: this.backups
    };
  }

  async clear(button: ActionButton): Promise<LogClearResult> {
    const target = resolveLogTarget(button);
    const activePath = target.path;
    const writer = this.writers.get(activePath);
    if (writer) await writer.drain();

    const paths = [activePath, ...logArchivePaths(activePath)];
    let removed = 0;
    for (const candidate of paths) {
      try {
        const info = await stat(candidate);
        if (info.isFile()) {
          await rm(candidate, { force: true });
          removed += 1;
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    this.writers.delete(activePath);
    return { ok: true, removed };
  }

  async flushAll(): Promise<void> {
    await Promise.all(Array.from(this.writers.values()).map((writer) => writer.drain()));
  }
}
