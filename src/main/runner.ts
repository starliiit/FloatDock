import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { stripVTControlCharacters } from 'node:util';
import spawn from 'cross-spawn';
import { resolveLogTarget, validateButton } from '@shared/logic';
import type {
  ActionButton,
  RunEvent,
  RunResult,
  RunStateEvent
} from '@shared/types';
import type { ConfigStore } from './config';
import { LogService, StreamDecoder } from './logger';
import { resolveWindowsHide } from './programInfo';

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

export function logTimestamp(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

function displayArg(arg: string): string {
  if (arg === '') return '""';
  if (/[\s"]/.test(arg)) return JSON.stringify(arg);
  return arg;
}

export function formatCommandForLog(program: string, args: string[]): string {
  return [program, ...args.map(displayArg)].join(' ');
}

interface ActiveRun {
  runId: string;
  buttonId: string;
  startedAt: number;
  finalized: boolean;
}

export interface RunnerDeps {
  store: ConfigStore;
  logs: LogService;
  emitRunEvent: (event: RunEvent) => void;
  emitRunState: (event: RunStateEvent) => void;
}

/**
 * Spawns configured programs without a shell re-tokenising arguments, pipes
 * stdout + stderr into the rolling log file and broadcasts lifecycle events.
 */
export class Runner {
  private readonly running = new Map<string, number>();
  private readonly hideWindowCache = new Map<string, boolean>();

  constructor(private readonly deps: RunnerDeps) {}

  /**
   * GUI programs must be started with windowsHide=false (SW_HIDE would hide
   * Notepad / Explorer's own window); console programs are hidden so only
   * their captured log output is produced. "hidden" / "visible" override it.
   */
  private resolveHideWindow(program: string, cwd: string, mode: ActionButton['windowMode']): boolean {
    if (process.platform !== 'win32') return false;
    if (mode === 'hidden') return true;
    if (mode === 'visible') return false;
    const key = `${program}\u0000${cwd}`;
    const cached = this.hideWindowCache.get(key);
    if (cached !== undefined) return cached;
    const resolved = resolveWindowsHide('auto', program, cwd);
    this.hideWindowCache.set(key, resolved);
    return resolved;
  }

  getRunningCount(buttonId: string): number {
    return this.running.get(buttonId) ?? 0;
  }

  async run(buttonId: string): Promise<RunResult> {
    const config = this.deps.store.get();
    const found = config.buttons.find((entry) => entry.id === buttonId);
    if (!found) return { ok: false, error: '按钮不存在，可能已被删除' };

    const errors = validateButton(found, config.buttons);
    if (errors.length > 0) return { ok: false, error: errors[0] };

    const snapshot: ActionButton = {
      ...structuredClone(found),
      program: found.program.trim(),
      cwd: found.cwd.trim(),
      logDir: found.logDir.trim(),
      args: found.args.filter((arg) => arg !== '')
    };

    try {
      await mkdir(snapshot.cwd, { recursive: true });
      const target = resolveLogTarget(snapshot);
      if (snapshot.logDir) await mkdir(snapshot.logDir, { recursive: true });
      else await mkdir(target.directory, { recursive: true });
    } catch (error) {
      return { ok: false, error: `无法准备工作目录或日志目录：${(error as Error).message}` };
    }

    const runId = randomUUID();
    const startedAt = Date.now();
    const target = resolveLogTarget(snapshot);
    const hideWindow = this.resolveHideWindow(snapshot.program, snapshot.cwd, snapshot.windowMode);
    const header = [
      `[${logTimestamp()}] [START] ${snapshot.name.trim()}`,
      `  command: ${formatCommandForLog(snapshot.program, snapshot.args)}`,
      `  cwd:     ${snapshot.cwd}`,
      `  log:     ${target.path}`,
      `  window:  ${hideWindow ? 'hidden' : 'visible'} (mode=${snapshot.windowMode})`,
      ''
    ].join('\n');

    // Write the header first: even an immediate ENOENT error then has a
    // complete START / ERROR / EXIT trail in the rolling log file.
    try {
      await this.deps.logs.append(snapshot, header);
    } catch (error) {
      const message = `无法写入日志文件：${(error as Error).message}`;
      this.deps.emitRunEvent({
        type: 'error',
        buttonId: snapshot.id,
        runId,
        message,
        at: Date.now()
      });
      return { ok: false, error: message };
    }

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(snapshot.program, snapshot.args, {
        cwd: snapshot.cwd,
        env: {
          ...process.env,
          PYTHONUTF8: process.env.PYTHONUTF8 ?? '1',
          PYTHONIOENCODING: process.env.PYTHONIOENCODING ?? 'utf-8'
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        // false for GUI apps (Notepad / Explorer need SW_SHOWNORMAL), true for
        // console apps so they do not flash a console window.
        windowsHide: hideWindow
      });
    } catch (error) {
      const message = friendlySpawnError(error as Error, snapshot.program);
      await this.deps.logs
        .append(snapshot, `[${logTimestamp()}] [ERROR] ${message}\n\n`)
        .catch(() => undefined);
      this.deps.emitRunEvent({ type: 'error', buttonId: snapshot.id, runId, message, at: Date.now() });
      return { ok: false, error: message };
    }

    const active: ActiveRun = {
      runId,
      buttonId: snapshot.id,
      startedAt,
      finalized: false
    };
    let hasStarted = false;

    const write = (text: string): void => {
      if (!text) return;
      void this.deps.logs.append(snapshot, text).catch((error: Error) => {
        this.deps.emitRunEvent({
          type: 'error',
          buttonId: snapshot.id,
          runId,
          message: `日志写入失败：${error.message}`,
          at: Date.now()
        });
      });
    };

    const stdoutDecoder = new StreamDecoder((text) => write(stripVTControlCharacters(text)));
    const stderrDecoder = new StreamDecoder((text) => write(stripVTControlCharacters(text)));

    child.stdout?.on('data', (chunk: Buffer | string) => stdoutDecoder.push(chunk));
    child.stderr?.on('data', (chunk: Buffer | string) => stderrDecoder.push(chunk));

    child.on('spawn', () => {
      if (active.finalized) return;
      hasStarted = true;
      this.incrementRunning(snapshot.id);
      this.deps.emitRunEvent({
        type: 'started',
        buttonId: snapshot.id,
        runId,
        pid: child.pid,
        at: Date.now()
      });
    });

    const finalize = async (
      exit: { code: number | null; signal: NodeJS.Signals | null },
      spawnError?: Error
    ): Promise<void> => {
      if (active.finalized) return;
      active.finalized = true;
      stdoutDecoder.end();
      stderrDecoder.end();

      const duration = ((Date.now() - active.startedAt) / 1000).toFixed(2);
      if (spawnError) {
        const message = friendlySpawnError(spawnError, snapshot.program);
        write(`[${logTimestamp()}] [ERROR] ${message}\n\n`);
        this.deps.emitRunEvent({
          type: 'error',
          buttonId: snapshot.id,
          runId,
          message,
          at: Date.now()
        });
      } else {
        const codeText = exit.code === null ? 'null' : String(exit.code);
        const signalText = exit.signal ? ` · signal=${exit.signal}` : '';
        write(
          `[${logTimestamp()}] [EXIT] code=${codeText}${signalText} · 耗时 ${duration}s\n\n`
        );
        this.deps.emitRunEvent({
          type: 'exited',
          buttonId: snapshot.id,
          runId,
          code: exit.code,
          signal: exit.signal,
          at: Date.now()
        });
      }
      if (hasStarted) this.decrementRunning(snapshot.id);
    };

    child.on('error', (error: Error) => {
      void finalize({ code: null, signal: null }, error);
    });
    child.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
      void finalize({ code, signal });
    });

    return { ok: true };
  }

  private incrementRunning(buttonId: string): void {
    const next = (this.running.get(buttonId) ?? 0) + 1;
    this.running.set(buttonId, next);
    this.deps.emitRunState({ buttonId, running: next });
  }

  private decrementRunning(buttonId: string): void {
    const next = Math.max(0, (this.running.get(buttonId) ?? 0) - 1);
    if (next === 0) this.running.delete(buttonId);
    else this.running.set(buttonId, next);
    this.deps.emitRunState({ buttonId, running: next });
  }
}

function friendlySpawnError(error: Error, program: string): string {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return `找不到程序「${program}」，请检查程序路径或命令名称`;
  if (code === 'EACCES' || code === 'EPERM') return `没有权限执行「${program}」`;
  if (code === 'ENOEXEC') return `无法直接执行「${program}」，请确认它是可执行文件或脚本`;
  return error.message;
}
