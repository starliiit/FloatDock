import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  detectProgramKind,
  readPeSubsystem,
  resolveProgramPath,
  resolveWindowsHide,
  shouldHideWindow
} from '../src/main/programInfo';

/** Minimal MZ + PE header sufficient for reading the optional-header Subsystem. */
function makeSyntheticPe(subsystem: number, options: { magic?: number; peSignature?: string } = {}): Buffer {
  const buffer = Buffer.alloc(512);
  buffer.write('MZ', 0, 'latin1');
  const peOffset = 0x80;
  buffer.writeUInt32LE(peOffset, 0x3c);
  buffer.write(options.peSignature ?? 'PE\0\0', peOffset, 'latin1');
  const optionalHeader = peOffset + 24;
  buffer.writeUInt16LE(options.magic ?? 0x20b, optionalHeader);
  buffer.writeUInt16LE(subsystem, optionalHeader + 68);
  return buffer;
}

function withTempFile(buffer: Buffer, name = 'sample.exe'): string {
  const dir = mkdtempSync(join(tmpdir(), 'floatdock-pe-test-'));
  const file = join(dir, name);
  writeFileSync(file, buffer);
  // Keep the directory alive just long enough for the synchronous assertions;
  // tests remove it via the returned path's directory.
  process.once('exit', () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failure
    }
  });
  return file;
}

test('readPeSubsystem recognises GUI, console and unusual PE images', () => {
  assert.equal(readPeSubsystem(withTempFile(makeSyntheticPe(2))), 'gui');
  assert.equal(readPeSubsystem(withTempFile(makeSyntheticPe(3))), 'console');
  assert.equal(readPeSubsystem(withTempFile(makeSyntheticPe(3, { magic: 0x10b }))), 'console');
  assert.equal(readPeSubsystem(withTempFile(makeSyntheticPe(1))), 'other');
  assert.equal(readPeSubsystem(withTempFile(makeSyntheticPe(2, { peSignature: 'XX\0\0' }))), null);
  assert.equal(readPeSubsystem(withTempFile(makeSyntheticPe(2, { magic: 0x999 }))), null);
  assert.equal(readPeSubsystem(withTempFile(Buffer.from('not a pe file'))), null);
  assert.equal(readPeSubsystem(join(tmpdir(), 'definitely-missing-floatdock.exe')), null);
});

test('window mode policy keeps GUI windows visible and hides console windows', () => {
  assert.equal(shouldHideWindow('auto', 'gui'), false);
  assert.equal(shouldHideWindow('auto', 'console'), true);
  assert.equal(shouldHideWindow('auto', 'unknown'), true);
  assert.equal(shouldHideWindow('hidden', 'gui'), true);
  assert.equal(shouldHideWindow('hidden', 'console'), true);
  assert.equal(shouldHideWindow('visible', 'console'), false);
  assert.equal(shouldHideWindow('visible', 'gui'), false);
});

test('resolveWindowsHide respects explicit overrides', () => {
  const cwd = tmpdir();
  assert.equal(resolveWindowsHide('hidden', 'notepad.exe', cwd), true);
  assert.equal(resolveWindowsHide('visible', 'cmd.exe', cwd), false);
  assert.equal(resolveWindowsHide('hidden', 'this-command-does-not-exist-xyz.exe', cwd), true);
});

test('detectProgramKind identifies real Windows GUI, console and script programs', { skip: process.platform !== 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'floatdock-kind-test-'));
  try {
    // notepad.exe / explorer.exe: GUI subsystem (or a Store-app alias, which is
    // also treated as GUI). cmd / powershell: console subsystem.
    assert.equal(detectProgramKind('notepad.exe', dir), 'gui');
    assert.equal(detectProgramKind('explorer.exe', dir), 'gui');
    assert.equal(detectProgramKind('cmd.exe', dir), 'console');
    assert.equal(detectProgramKind('powershell.exe', dir), 'console');

    const script = join(dir, 'build-script.bat');
    writeFileSync(script, '@echo off\r\necho hello\r\n');
    assert.equal(detectProgramKind(script, dir), 'console');
    assert.equal(detectProgramKind('build-script.bat', dir), 'console'); // relative to cwd

    assert.equal(resolveWindowsHide('auto', 'notepad.exe', dir), false);
    assert.equal(resolveWindowsHide('auto', 'explorer.exe', dir), false);
    assert.equal(resolveWindowsHide('auto', 'cmd.exe', dir), true);
    assert.equal(resolveWindowsHide('auto', script, dir), true);
    assert.equal(resolveWindowsHide('visible', 'cmd.exe', dir), false);
    assert.equal(resolveWindowsHide('hidden', 'notepad.exe', dir), true);

    // Unresolvable commands report unknown kind (the spawn error explains it).
    assert.equal(resolveProgramPath('floatdock-no-such-command-xyz', dir), null);
    assert.equal(detectProgramKind('floatdock-no-such-command-xyz', dir), 'unknown');
    assert.equal(resolveWindowsHide('auto', 'floatdock-no-such-command-xyz.exe', dir), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
