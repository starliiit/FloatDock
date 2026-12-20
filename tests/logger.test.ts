import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOG_MAX_BYTES } from '../src/shared/constants';
import { LogService, RollingFileWriter, StreamDecoder } from '../src/main/logger';

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'floatdock-log-test-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return -1;
    throw error;
  }
}

test('RollingFileWriter rotates before exceeding maxBytes and keeps the newest data', async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, 'app.log');
    const writer = new RollingFileWriter(file, { maxBytes: 10, backups: 2 });

    await writer.append('abcdef');
    await writer.append('ghijkl');
    assert.equal(await readFile(file, 'utf8'), 'kl');
    assert.equal(await readFile(`${file}.1`, 'utf8'), 'abcdefghij');

    await writer.append('mnopqrst');
    await writer.append('uvwxyz');
    assert.equal(await readFile(`${file}.2`, 'utf8'), 'abcdefghij');
    assert.equal(await readFile(`${file}.1`, 'utf8'), 'klmnopqrst');
    assert.equal(await readFile(file, 'utf8'), 'uvwxyz');

    // One huge chunk is split across several rotated files.
    const huge = '0123456789ABCDEF';
    await writer.append(huge);
    assert.equal(await readFile(`${file}.2`, 'utf8'), 'uvwxyz0123');
    assert.equal(await readFile(`${file}.1`, 'utf8'), '456789ABCD');
    assert.equal(await readFile(file, 'utf8'), 'EF');

    for (const candidate of [file, `${file}.1`, `${file}.2`]) {
      assert.ok((await sizeOf(candidate)) <= 10);
    }
    // The oldest bytes were dropped, everything else is preserved in order.
    const combined =
      (await readFile(`${file}.2`, 'utf8')) +
      (await readFile(`${file}.1`, 'utf8')) +
      (await readFile(file, 'utf8'));
    assert.equal(combined, 'uvwxyz' + '0123456789ABCDEF');
    assert.equal(await sizeOf(`${file}.3`), -1);
  });
});

test('RollingFileWriter defaults to 5 MB per file and 3 backups', async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, 'big.log');
    const writer = new RollingFileWriter(file);
    assert.equal(writer.maxBytes, 5 * 1024 * 1024);
    assert.equal(writer.maxBytes, LOG_MAX_BYTES);
    assert.equal(writer.backups, 3);

    const totalBytes = 5 * 1024 * 1024 * 2 + 300 * 1024;
    const payload = Buffer.alloc(totalBytes, 0x61); // "a" * 10.29 MB
    await writer.append(payload);

    const active = await sizeOf(file);
    const first = await sizeOf(`${file}.1`);
    const second = await sizeOf(`${file}.2`);
    const third = await sizeOf(`${file}.3`);

    assert.ok(active <= LOG_MAX_BYTES);
    assert.ok(first <= LOG_MAX_BYTES);
    assert.ok(second <= LOG_MAX_BYTES);
    assert.equal(third, -1);
    assert.equal(active + first + second, totalBytes);
    assert.equal(first, LOG_MAX_BYTES);
    assert.equal(second, LOG_MAX_BYTES);
    assert.equal(active, 300 * 1024);
  });
});

test('RollingFileWriter drops the oldest backup once its history is full', async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, 'app.log');
    const writer = new RollingFileWriter(file, { maxBytes: 4, backups: 3 });
    for (const chunk of ['AAAA', 'BBBB', 'CCCC', 'DDDD', 'EEEE']) {
      await writer.append(chunk);
    }
    assert.equal(await readFile(file, 'utf8'), 'EEEE');
    assert.equal(await readFile(`${file}.1`, 'utf8'), 'DDDD');
    assert.equal(await readFile(`${file}.2`, 'utf8'), 'CCCC');
    assert.equal(await readFile(`${file}.3`, 'utf8'), 'BBBB');
    assert.equal(await sizeOf(`${file}.4`), -1);
  });
});

test('RollingFileWriter serialises concurrent writes and creates missing directories', async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, 'nested', 'deeper', 'app.log');
    const writer = new RollingFileWriter(file, { maxBytes: 6, backups: 5 });
    await Promise.all([
      writer.append('111'),
      writer.append('222'),
      writer.append('333'),
      writer.append('444')
    ]);
    const files = [file, `${file}.1`, `${file}.2`, `${file}.3`, `${file}.4`, `${file}.5`];
    let all = '';
    for (const candidate of files.slice().reverse()) {
      const size = await sizeOf(candidate);
      if (size >= 0) {
        assert.ok(size <= 6);
        all += await readFile(candidate, 'utf8');
      }
    }
    assert.equal(all, '111222333444');
  });
});

test('StreamDecoder handles UTF-8 split at arbitrary byte boundaries', () => {
  const out: string[] = [];
  const decoder = new StreamDecoder((text) => out.push(text));
  const payload = Buffer.from('第一行：你好，世界\r\nsecond line\n第三行没有换行', 'utf8');
  // Feed one byte at a time to stress partial multi-byte sequences.
  for (let index = 0; index < payload.length; index += 1) {
    decoder.push(payload.subarray(index, index + 1));
  }
  decoder.end();
  assert.equal(out.join(''), '第一行：你好，世界\r\nsecond line\n第三行没有换行');
});

test('StreamDecoder falls back to GB18030 for legacy Windows console output', () => {
  const out: string[] = [];
  const decoder = new StreamDecoder((text) => out.push(text));
  // GBK: 中文 = D6 D0 CE C4, 测试 = B2 E2 CA D4
  decoder.push(Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4, 0x0d, 0x0a]));
  decoder.push(Buffer.from('done\n', 'ascii'));
  decoder.end();
  assert.equal(out.join(''), '中文测试\r\ndone\n');
});

test('StreamDecoder emits carriage-return progress updates without newlines', () => {
  const out: string[] = [];
  const decoder = new StreamDecoder((text) => out.push(text));
  decoder.push('downloading 10%\r');
  decoder.push('downloading 55%\r');
  decoder.push('downloading 100%\n');
  decoder.end();
  assert.deepEqual(out, ['downloading 10%\r', 'downloading 55%\r', 'downloading 100%\n']);
});

test('LogService appends with rotation, reads a tail and clears all files', async () => {
  await withTempDir(async (dir) => {
    const events: string[] = [];
    const service = new LogService((event) => events.push(event.text), 32, 2);
    const button = {
      id: 'b1',
      name: '构建任务',
      icon: { type: 'builtin' as const, name: 'rocket' as const },
      program: 'node',
      args: ['-v'],
      cwd: dir,
      logDir: '',
      windowMode: 'auto' as const,
      logEnabled: true,
      logMaxMB: 5
    };

    await service.append(button, 'A'.repeat(20));
    await service.append(button, 'B'.repeat(20));
    await service.append(button, 'C'.repeat(20));

    const active = join(dir, '构建任务.log');
    assert.ok((await sizeOf(active)) <= 32);
    assert.ok((await sizeOf(`${active}.1`)) <= 32);
    assert.equal(events.length, 3);

    const read = await service.read(button);
    assert.equal(read.exists, true);
    assert.equal(read.fileName, '构建任务.log');
    assert.equal(read.directory, dir);
    assert.equal(read.maxBytes, 32);
    assert.equal(read.backups, 2);
    assert.ok(read.totalSize <= 96);
    assert.equal(read.truncated, false);
    assert.ok(read.content.length > 0);
    assert.ok(read.files.length >= 2);

    // Reading returns the active file; the previous two rotations are kept as history.
    await service.append(button, 'D'.repeat(90));
    const tail = await service.read(button);
    assert.equal(tail.truncated, false);
    assert.equal(tail.content, 'D'.repeat(22));
    assert.equal(tail.activeSize, 22);
    assert.equal(tail.files.length, 3);
    assert.equal(tail.totalSize, 86);
    assert.ok(tail.activeSize <= 32);

    // Custom log dir override.
    const customDir = join(dir, 'custom-logs');
    const customButton = { ...button, logDir: customDir };
    await service.append(customButton, 'hello custom\n');
    const customRead = await service.read(customButton);
    assert.equal(customRead.path, join(customDir, '构建任务.log'));
    assert.match(customRead.content, /hello custom/);

    const cleared = await service.clear(button);
    assert.equal(cleared.ok, true);
    assert.ok(cleared.removed >= 1);
    for (const candidate of [active, `${active}.1`, `${active}.2`]) {
      assert.equal(await sizeOf(candidate), -1);
    }
    const afterClear = await service.read(button);
    assert.equal(afterClear.exists, false);
    assert.equal(afterClear.content, '');
    // Custom dir log is untouched by clearing the default one.
    assert.ok((await sizeOf(join(customDir, '构建任务.log'))) > 0);
  });
});

test('LogService serialises header, chunks and footer in order', async () => {
  await withTempDir(async (dir) => {
    const service = new LogService();
    const button = {
      id: 'b1',
      name: 'order',
      icon: { type: 'builtin' as const, name: 'rocket' as const },
      program: 'node',
      args: [],
      cwd: dir,
      logDir: '',
      windowMode: 'auto' as const,
      logEnabled: true,
      logMaxMB: 5
    };
    const writes = ['[START]\n', 'line 1\n', 'line 2\n', '[EXIT]\n'];
    await Promise.all(writes.map((chunk) => service.append(button, chunk)));
    const read = await service.read(button);
    assert.equal(read.content, writes.join(''));
    await writeFile(join(dir, 'keep.txt'), 'x');
  });
});

test('LogService honours per-button log toggle and max size', async () => {
  await withTempDir(async (dir) => {
    const events: string[] = [];
    const service = new LogService((event) => events.push(event.text));
    const button = {
      id: 'b1',
      name: 'custom-limit',
      icon: { type: 'builtin' as const, name: 'rocket' as const },
      program: 'node',
      args: [],
      cwd: dir,
      logDir: '',
      windowMode: 'auto' as const,
      logEnabled: true,
      logMaxMB: 1
    };

    // 1.5 MB of output with a 1 MB per-button limit => rotates once.
    await service.append(button, 'x'.repeat(1_500_000));
    const active = join(dir, 'custom-limit.log');
    const first = `${active}.1`;
    assert.ok((await sizeOf(active)) <= 1024 * 1024);
    assert.ok((await sizeOf(first)) <= 1024 * 1024);
    assert.ok((await sizeOf(active)) > 0);
    assert.ok((await sizeOf(first)) > 0);
    const read = await service.read(button);
    assert.equal(read.maxBytes, 1024 * 1024);
    assert.equal(read.totalSize, 1_500_000);
    assert.ok(events.length === 1);

    // Turning logging off creates nothing new and emits no append events.
    const offDir = join(dir, 'off');
    const disabled = { ...button, id: 'b2', name: 'disabled', cwd: offDir, logEnabled: false };
    await service.append(disabled, 'should not be written\n');
    assert.equal(await sizeOf(join(offDir, 'disabled.log')), -1);
    assert.equal(events.length, 1);
    const disabledRead = await service.read(disabled);
    assert.equal(disabledRead.exists, false);
    assert.equal(disabledRead.maxBytes, 1024 * 1024);
  });
});
