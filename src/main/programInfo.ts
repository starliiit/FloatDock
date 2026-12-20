import { spawnSync } from 'node:child_process';
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { delimiter, extname, isAbsolute, join, resolve } from 'node:path';
import type { WindowMode } from '@shared/types';

export type PeSubsystem = 'gui' | 'console' | 'other' | null;
export type ProgramKind = 'gui' | 'console' | 'unknown';

const SCRIPT_EXTENSIONS = new Set([
  '.bat',
  '.cmd',
  '.ps1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.msc'
]);

const PE_EXTENSIONS = new Set(['.exe', '.com', '.scr']);

function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function pathExtensions(): string[] {
  const raw =
    process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC';
  return raw
    .split(';')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

function withExtensions(basePath: string): string | null {
  if (isFile(basePath)) return basePath;
  if (!extname(basePath)) {
    for (const extension of pathExtensions()) {
      const candidate = `${basePath}${extension}`;
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Resolves a program the same way Windows launch would: explicit paths are
 * checked directly, bare names go through `where.exe` first and then a manual
 * cwd / System32 / PATH search using PATHEXT (important when where.exe output
 * is not UTF-8 and contains non-ASCII folders).
 */
export function resolveProgramPath(program: string, cwd: string): string | null {
  const name = program.trim();
  if (!name) return null;

  const hasDirectory = /[\\/]/.test(name) || /^[A-Za-z]:/.test(name);
  if (hasDirectory) {
    const basePath = isAbsolute(name) ? name : resolve(cwd, name);
    return withExtensions(basePath);
  }

  try {
    const result = spawnSync('where.exe', [name], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 3000
    });
    if (result.status === 0 && typeof result.stdout === 'string') {
      const first = result.stdout
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
      if (first && isFile(first)) return first;
    }
  } catch {
    // fall through to the manual search below
  }

  const directories: string[] = [];
  const pushDirectory = (value: string | undefined): void => {
    if (!value) return;
    const cleaned = value.trim().replace(/^"+|"+$/g, '');
    if (cleaned) directories.push(cleaned);
  };

  pushDirectory(process.env.SystemRoot ? join(process.env.SystemRoot, 'System32') : undefined);
  pushDirectory(process.env.SystemRoot);
  for (const entry of (process.env.PATH ?? '').split(delimiter)) pushDirectory(entry);
  pushDirectory(cwd);

  const seen = new Set<string>();
  for (const directory of directories) {
    const key = directory.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const resolved = withExtensions(join(directory, name));
    if (resolved) return resolved;
  }
  return null;
}

/**
 * Reads the Subsystem field from a Windows PE optional header.
 * 2 = IMAGE_SUBSYSTEM_WINDOWS_GUI, 3 = IMAGE_SUBSYSTEM_WINDOWS_CUI.
 * Returns null for aliases / non-PE files / unreadable headers.
 */
export function readPeSubsystem(filePath: string): PeSubsystem {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const dosHeader = Buffer.alloc(64);
    if (readSync(fd, dosHeader, 0, 64, 0) < 64) return null;
    if (dosHeader[0] !== 0x4d || dosHeader[1] !== 0x5a) return null; // "MZ"

    const peOffset = dosHeader.readUInt32LE(0x3c);
    if (peOffset < 64 || peOffset > 0x20000000) return null;

    const signature = Buffer.alloc(4);
    if (readSync(fd, signature, 0, 4, peOffset) < 4) return null;
    if (signature.toString('latin1') !== 'PE\0\0') return null;

    // Optional header starts after the 4-byte signature + 20-byte COFF header.
    // Subsystem sits at offset 68 in both PE32 and PE32+ optional headers.
    const optionalHeader = Buffer.alloc(70);
    if (readSync(fd, optionalHeader, 0, 70, peOffset + 24) < 70) return null;
    const magic = optionalHeader.readUInt16LE(0);
    if (magic !== 0x10b && magic !== 0x20b) return null;

    const subsystem = optionalHeader.readUInt16LE(68);
    if (subsystem === 2) return 'gui';
    if (subsystem === 3) return 'console';
    return 'other';
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // ignore close errors
      }
    }
  }
}

/**
 * Classifies how a program should be treated in "auto" window mode.
 * - gui: visible window (Notepad, Explorer, Windows Terminal, Store app aliases)
 * - console: hidden console, captured stdout/stderr (PowerShell, Node, cmd, scripts)
 * - unknown: could not be resolved (spawn will report the real error)
 */
export function detectProgramKind(program: string, cwd: string): ProgramKind {
  const resolved = resolveProgramPath(program, cwd);
  if (!resolved) return 'unknown';

  const extension = extname(resolved).toLowerCase();
  if (PE_EXTENSIONS.has(extension)) {
    const subsystem = readPeSubsystem(resolved);
    if (subsystem === 'console') return 'console';
    if (subsystem === 'gui') return 'gui';
    // Unreadable PE or an unusual subsystem. Packaged Store-app aliases
    // (e.g. Windows 11 Notepad) are reparse points without a PE payload, so
    // prefer showing a window over silently hiding a GUI application.
    return 'gui';
  }

  if (!extension || SCRIPT_EXTENSIONS.has(extension)) return 'console';
  return 'console';
}

export function shouldHideWindow(windowMode: WindowMode, programKind: ProgramKind): boolean {
  if (windowMode === 'hidden') return true;
  if (windowMode === 'visible') return false;
  return programKind !== 'gui';
}

/** Resolves the final `windowsHide` flag for a button click. */
export function resolveWindowsHide(windowMode: WindowMode, program: string, cwd: string): boolean {
  if (windowMode === 'hidden') return true;
  if (windowMode === 'visible') return false;
  return shouldHideWindow('auto', detectProgramKind(program, cwd));
}
