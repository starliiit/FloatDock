export type ThemeId = 'neu' | 'swiss' | 'brutal';
export type LogoId = 'orbit' | 'squircle';
export type BallShape = 'circle' | 'rounded';

export const BUILTIN_ICON_NAMES = [
  'terminal',
  'folder',
  'globe',
  'music',
  'camera',
  'code',
  'rocket',
  'note',
  'download',
  'cloud',
  'gamepad',
  'wrench',
  'mail',
  'chat',
  'calendar',
  'bolt'
] as const;

export type BuiltinIconName = (typeof BUILTIN_ICON_NAMES)[number];

export interface BuiltinIconConfig {
  type: 'builtin';
  name: BuiltinIconName;
}

export interface LettersIconConfig {
  type: 'letters';
  /** 1–4 uppercase English letters or 1–2 Chinese characters, e.g. "AB" or "浮坞". */
  letters: string;
  /**
   * 0–5 are the six curated built-in compositions. Any value >= 6 selects a
   * deterministic procedural composition (constrained palette + layout + decor),
   * giving an unbounded number of combinations.
   */
  style: number;
}

export type IconConfig = BuiltinIconConfig | LettersIconConfig;

/**
 * Controls whether the launched program's window is visible.
 * auto = inspect the executable: GUI programs (Notepad, Explorer, …) show their
 * window, console programs (PowerShell, Node, .cmd scripts, …) stay hidden.
 */
export type WindowMode = 'auto' | 'hidden' | 'visible';

export interface ActionButton {
  id: string;
  name: string;
  icon: IconConfig;
  /** Executable path or a command that can be resolved from PATH. */
  program: string;
  /** Each item is passed as one argument (no shell re-tokenising). */
  args: string[];
  /** Working directory for the process and the default log directory. */
  cwd: string;
  /** Empty means "write logs to cwd". */
  logDir: string;
  windowMode: WindowMode;
  /** When false, the program runs normally but no log is written. */
  logEnabled: boolean;
  /** Rolling log limit per file in MB (1–100, default 5). */
  logMaxMB: number;
}

export interface Preferences {
  launchAtLogin: boolean;
  autoCollapse: boolean;
}

export interface DockConfig {
  version: 1;
  theme: ThemeId;
  logo: LogoId;
  ballShape: BallShape;
  /** Overall dock size in px: the visible ball diameter (40–140, default 68). */
  dockSize: number;
  buttons: ActionButton[];
  /** Last known ball centre in screen DIPs. null = default bottom-right. */
  ball: {
    x: number | null;
    y: number | null;
  };
  preferences: Preferences;
}

export type SettingsPayload = Pick<
  DockConfig,
  'theme' | 'logo' | 'ballShape' | 'dockSize' | 'buttons' | 'preferences'
>;

export interface ConfigChangedEvent {
  config: DockConfig;
  source: 'ball' | 'reset' | 'settings';
}

export interface AppInfo {
  version: string;
  platform: string;
  defaultCwd: string;
  configDir: string;
  configFile: string;
  logMaxBytes: number;
  logBackups: number;
  maxButtons: number;
}

export interface OverlayLayout {
  width: number;
  height: number;
  ballX: number;
  ballY: number;
  corner: {
    horizontal: 'left' | 'right';
    vertical: 'top' | 'bottom';
  };
}

export interface OverlayBallResult {
  x: number;
  y: number;
}

export interface RunResult {
  ok: boolean;
  error?: string;
}

export interface RunEvent {
  type: 'started' | 'error' | 'exited';
  buttonId: string;
  runId: string;
  pid?: number;
  code?: number | null;
  signal?: string | null;
  message?: string;
  at: number;
}

export interface RunStateEvent {
  buttonId: string;
  running: number;
}

export interface LogFileInfo {
  path: string;
  name: string;
  size: number;
  updatedAt: number;
}

export interface LogReadResult {
  buttonId: string;
  name: string;
  directory: string;
  fileName: string;
  path: string;
  exists: boolean;
  content: string;
  truncated: boolean;
  files: LogFileInfo[];
  activeSize: number;
  totalSize: number;
  maxBytes: number;
  backups: number;
}

export interface LogAppendEvent {
  buttonId: string;
  path: string;
  text: string;
  at: number;
}

export interface LogClearResult {
  ok: boolean;
  removed: number;
}

export interface DockApi {
  config: {
    get(): Promise<DockConfig>;
    save(payload: SettingsPayload): Promise<void>;
    /** Synchronous flush for window close; returns true when persisted. */
    saveSync(payload: SettingsPayload): boolean;
    reset(): Promise<void>;
    onChanged(listener: (event: ConfigChangedEvent) => void): () => void;
  };
  app: {
    info(): Promise<AppInfo>;
    openConfigDir(): Promise<void>;
  };
  dialog: {
    pickProgram(): Promise<string | null>;
    pickDirectory(defaultPath?: string): Promise<string | null>;
  };
  runner: {
    run(buttonId: string): Promise<RunResult>;
    onEvent(listener: (event: RunEvent) => void): () => void;
    onState(listener: (event: RunStateEvent) => void): () => void;
  };
  logs: {
    read(buttonId: string): Promise<LogReadResult | null>;
    clear(buttonId: string): Promise<LogClearResult>;
    openFolder(buttonId: string): Promise<void>;
    onAppend(listener: (event: LogAppendEvent) => void): () => void;
  };
  overlay: {
    expand(): Promise<OverlayLayout>;
    collapse(): Promise<OverlayLayout>;
    moveBall(center: OverlayBallResult): Promise<OverlayBallResult>;
    commitBall(): Promise<void>;
    resetPosition(): Promise<void>;
    openSettings(): Promise<void>;
    onDismiss(listener: () => void): () => void;
    onBallSync(listener: (layout: OverlayLayout) => void): () => void;
  };
}
