import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { dirname } from 'node:path';
import {
  DEFAULT_DOCK_SIZE,
  DEFAULT_LOG_MAX_MB,
  isBallShape,
  isBuiltinIconName,
  isLogoId,
  isThemeId,
  LOG_MAX_MB,
  LOG_MIN_MB,
  MAX_BUTTONS
} from '@shared/constants';
import {
  defaultGlyphStyle,
  normalizeDockSize,
  normalizeGlyphStyle,
  normalizeGlyphText
} from '@shared/logic';
import type {
  ActionButton,
  BuiltinIconName,
  DockConfig,
  IconConfig,
  Preferences,
  SettingsPayload,
  WindowMode
} from '@shared/types';

export interface DefaultConfigOptions {
  workspaceDir: string;
  downloadsDir: string;
  platform: NodeJS.Platform;
}

function button(
  name: string,
  icon: IconConfig,
  program: string,
  args: string[],
  cwd: string
): ActionButton {
  return {
    id: randomUUID(),
    name,
    icon,
    program,
    args,
    cwd,
    logDir: '',
    windowMode: 'auto',
    logEnabled: true,
    logMaxMB: DEFAULT_LOG_MAX_MB
  };
}

function letters(lettersValue: string): IconConfig {
  return {
    type: 'letters',
    letters: normalizeGlyphText(lettersValue),
    style: defaultGlyphStyle(lettersValue)
  };
}

function builtin(name: BuiltinIconName): IconConfig {
  return { type: 'builtin', name };
}

export function createDefaultConfig(options: DefaultConfigOptions): DockConfig {
  const { workspaceDir, downloadsDir, platform } = options;
  const base: DockConfig = {
    version: 1,
    theme: 'neu',
    logo: 'orbit',
    ballShape: 'circle',
    dockSize: DEFAULT_DOCK_SIZE,
    buttons: [],
    ball: { x: null, y: null },
    preferences: {
      launchAtLogin: false,
      autoCollapse: true
    }
  };

  if (platform === 'win32') {
    const psCommand = [
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8;',
      "Write-Output 'FloatDock 系统信息';",
      'Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version | Format-List;',
      "Write-Output ('记录时间: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))"
    ].join(' ');
    base.buttons = [
      button(
        '系统信息',
        letters('SI'),
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psCommand],
        workspaceDir
      ),
      button('记事本', builtin('note'), 'notepad.exe', [], workspaceDir),
      button('文件', builtin('folder'), 'explorer.exe', [workspaceDir], workspaceDir),
      button('下载', builtin('download'), 'explorer.exe', [downloadsDir], workspaceDir)
    ];
  } else if (platform === 'darwin') {
    base.buttons = [
      button('系统信息', letters('SI'), '/usr/bin/uname', ['-a'], workspaceDir),
      button('文本编辑', builtin('note'), '/usr/bin/open', ['-a', 'TextEdit'], workspaceDir),
      button('访达', builtin('folder'), '/usr/bin/open', [workspaceDir], workspaceDir),
      button('下载', builtin('download'), '/usr/bin/open', [downloadsDir], workspaceDir)
    ];
  } else {
    base.buttons = [
      button('系统信息', letters('SI'), '/usr/bin/uname', ['-a'], workspaceDir),
      button('文件', builtin('folder'), '/usr/bin/xdg-open', [workspaceDir], workspaceDir),
      button('下载', builtin('download'), '/usr/bin/xdg-open', [downloadsDir], workspaceDir),
      button('日历', builtin('calendar'), '/usr/bin/cal', [], workspaceDir)
    ];
  }

  return base;
}

function normalizeIcon(raw: unknown): IconConfig {
  if (raw && typeof raw === 'object') {
    const candidate = raw as Partial<{ type: string; name: unknown; letters: unknown; style: unknown }>;
    if (candidate.type === 'builtin' && isBuiltinIconName(candidate.name)) {
      return { type: 'builtin', name: candidate.name };
    }
    if (candidate.type === 'letters') {
      const lettersValue = normalizeGlyphText(typeof candidate.letters === 'string' ? candidate.letters : '');
      const style = Number.isFinite(candidate.style)
        ? normalizeGlyphStyle(candidate.style as number)
        : defaultGlyphStyle(lettersValue);
      return { type: 'letters', letters: lettersValue, style };
    }
  }
  return { type: 'builtin', name: 'rocket' };
}

export function normalizeButton(raw: unknown, seenIds: Set<string>): ActionButton | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  let id = typeof source.id === 'string' && source.id.trim() ? source.id.trim().slice(0, 80) : randomUUID();
  if (seenIds.has(id)) id = randomUUID();
  seenIds.add(id);

  return {
    id,
    name: typeof source.name === 'string' ? source.name.slice(0, 60) : '未命名按钮',
    icon: normalizeIcon(source.icon),
    program: typeof source.program === 'string' ? source.program.slice(0, 2048) : '',
    args: Array.isArray(source.args)
      ? source.args.map((arg) => (typeof arg === 'string' ? arg : String(arg ?? ''))).slice(0, 64)
      : [],
    cwd: typeof source.cwd === 'string' ? source.cwd.slice(0, 2048) : '',
    logDir: typeof source.logDir === 'string' ? source.logDir.slice(0, 2048) : '',
    windowMode: normalizeWindowMode(source.windowMode),
    logEnabled: typeof source.logEnabled === 'boolean' ? source.logEnabled : true,
    logMaxMB:
      typeof source.logMaxMB === 'number' && Number.isFinite(source.logMaxMB)
        ? Math.min(LOG_MAX_MB, Math.max(LOG_MIN_MB, source.logMaxMB))
        : DEFAULT_LOG_MAX_MB
  };
}

function normalizeWindowMode(raw: unknown): WindowMode {
  return raw === 'hidden' || raw === 'visible' || raw === 'auto' ? raw : 'auto';
}

function normalizePreferences(raw: unknown, fallback: Preferences): Preferences {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const source = raw as Record<string, unknown>;
  return {
    launchAtLogin: typeof source.launchAtLogin === 'boolean' ? source.launchAtLogin : fallback.launchAtLogin,
    autoCollapse: typeof source.autoCollapse === 'boolean' ? source.autoCollapse : fallback.autoCollapse
  };
}

/** Repairs a loaded/partial config without ever throwing. */
export function normalizeConfig(raw: unknown, fallback: DockConfig): DockConfig {
  if (!raw || typeof raw !== 'object') return fallback;
  const source = raw as Record<string, unknown>;
  const seenIds = new Set<string>();
  let buttons = fallback.buttons;
  if (Array.isArray(source.buttons)) {
    buttons = source.buttons
      .map((entry) => normalizeButton(entry, seenIds))
      .filter((entry): entry is ActionButton => entry !== null)
      .slice(0, MAX_BUTTONS);
  }
  const rawBall = source.ball && typeof source.ball === 'object' ? (source.ball as Record<string, unknown>) : null;
  const ballX = typeof rawBall?.x === 'number' && Number.isFinite(rawBall.x) ? rawBall.x : null;
  const ballY = typeof rawBall?.y === 'number' && Number.isFinite(rawBall.y) ? rawBall.y : null;

  return {
    version: 1,
    theme: isThemeId(source.theme) ? source.theme : fallback.theme,
    logo: isLogoId(source.logo) ? source.logo : fallback.logo,
    ballShape: isBallShape(source.ballShape) ? source.ballShape : fallback.ballShape,
    dockSize: normalizeDockSize(source.dockSize),
    buttons,
    ball: { x: ballX, y: ballY },
    preferences: normalizePreferences(source.preferences, fallback.preferences)
  };
}

export class ConfigStore {
  private config: DockConfig;

  constructor(
    readonly filePath: string,
    private readonly createDefaults: () => DockConfig
  ) {
    this.config = this.load();
  }

  private load(): DockConfig {
    const fallback = this.createDefaults();
    if (!existsSync(this.filePath)) return fallback;
    try {
      const text = readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(text) as unknown;
      return normalizeConfig(parsed, fallback);
    } catch {
      // Corrupted config: keep a copy for inspection and start clean.
      try {
        const backup = `${this.filePath}.corrupt-${Date.now()}`;
        mkdirSync(dirname(backup), { recursive: true });
        writeFileSync(backup, readFileSync(this.filePath));
      } catch {
        // best effort only
      }
      return fallback;
    }
  }

  get(): DockConfig {
    return structuredClone(this.config);
  }

  getButton(buttonId: string): ActionButton | undefined {
    return this.config.buttons.find((entry) => entry.id === buttonId);
  }

  /** Used by the settings window. Ball position is owned by the overlay. */
  async saveFromSettings(payload: SettingsPayload): Promise<DockConfig> {
    return this.saveFromSettingsSync(payload);
  }

  /**
   * Synchronous variant used for the beforeunload flush and normal IPC saves.
   * The config is a few KB, so a blocking write costs ~1 ms and removes every
   * race between a closing window and an in-flight asynchronous save.
   */
  saveFromSettingsSync(payload: SettingsPayload): DockConfig {
    const fallback = this.config;
    const normalized = normalizeConfig(
      {
        theme: payload?.theme,
        logo: payload?.logo,
        ballShape: payload?.ballShape,
        dockSize: payload?.dockSize,
        buttons: payload?.buttons,
        preferences: payload?.preferences,
        ball: fallback.ball
      },
      fallback
    );
    // Keep the live ball position regardless of what settings had cached.
    normalized.ball = { ...this.config.ball };
    this.config = normalized;
    this.persistSync();
    return this.get();
  }

  async setBall(center: { x: number; y: number }): Promise<DockConfig> {
    this.config.ball = { x: center.x, y: center.y };
    this.persistSync();
    return this.get();
  }

  /** Restores defaults. Optionally persists the resolved ball position in one write. */
  async reset(ball?: { x: number; y: number } | null): Promise<DockConfig> {
    this.config = this.createDefaults();
    if (ball) this.config.ball = { x: ball.x, y: ball.y };
    this.persistSync();
    return this.get();
  }

  setRuntimeBall(center: { x: number; y: number }): void {
    this.config.ball = { x: center.x, y: center.y };
  }

  private persistSync(): void {
    const snapshot = JSON.stringify(this.config, null, 2);
    const target = this.filePath;
    const temp = `${this.filePath}.tmp`;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(temp, snapshot, 'utf8');

    // Windows can briefly lock the destination (indexers, antivirus scanners,
    // backup agents). Retry the atomic rename, then fall back to an in-place
    // write so saving never fails because of a transient sharing violation.
    let renameError: unknown;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        renameSync(temp, target);
        return;
      } catch (error) {
        renameError = error;
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') break;
        sleepSync(15 * (attempt + 1));
      }
    }

    try {
      writeFileSync(target, snapshot, 'utf8');
    } catch {
      throw renameError;
    }
    try {
      rmSync(temp, { force: true });
    } catch {
      // temp file cleanup is best-effort
    }
  }

  async flush(): Promise<void> {
    // All writes are synchronous; nothing can still be pending here.
  }
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
