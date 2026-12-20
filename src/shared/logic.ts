import {
  DEFAULT_DOCK_SIZE,
  DOCK_SIZE_MAX,
  DOCK_SIZE_MIN,
  LETTER_STYLE_COUNT,
  LOG_BACKUPS,
  LOG_MAX_BYTES,
  LOG_MAX_MB,
  LOG_MIN_MB,
  MAX_BUTTONS,
  OVERLAY
} from './constants';
import {
  isLegacyGlyphStyle,
  nextGlyphStyle,
  normalizeGlyphStyle,
  randomGlyphStyle
} from './glyph-style';
import type {
  ActionButton,
  DockConfig,
  OverlayLayout,
  SettingsPayload
} from './types';

export interface Point {
  x: number;
  y: number;
}

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowBounds extends Area {}

export function clampNumber(value: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
}

/** Clamps a requested dock size (px) to the supported range and rounds to whole px. */
export function normalizeDockSize(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_DOCK_SIZE;
  return Math.round(clampNumber(numeric, DOCK_SIZE_MIN, DOCK_SIZE_MAX));
}

export interface DockMetrics {
  /** Visible ball diameter / tile size in px. */
  size: number;
  scale: number;
  collapsedSize: number;
  expandedWidth: number;
  expandedHeight: number;
  ballRadius: number;
  edgeMargin: number;
  clusterGap: number;
}

/** Derived window geometry for a given dock size (default 68 px => 140 / 460×432). */
export function dockMetrics(dockSize: number = DEFAULT_DOCK_SIZE): DockMetrics {
  const size = normalizeDockSize(dockSize);
  const scale = size / DEFAULT_DOCK_SIZE;
  return {
    size,
    scale,
    collapsedSize: Math.round(OVERLAY.collapsedSize * scale),
    expandedWidth: Math.round(OVERLAY.expandedWidth * scale),
    expandedHeight: Math.round(OVERLAY.expandedHeight * scale),
    ballRadius: OVERLAY.ballRadius * scale,
    edgeMargin: OVERLAY.edgeMargin * scale,
    clusterGap: OVERLAY.clusterGap * scale
  };
}

/** Default resting place: bottom-right of the given work area. */
export function defaultBallCenter(workArea: Area, dockSize: number = DEFAULT_DOCK_SIZE): Point {
  const metrics = dockMetrics(dockSize);
  return clampCollapsedBallCenter(
    {
      x: workArea.x + workArea.width - 60 * metrics.scale,
      y: workArea.y + workArea.height - 60 * metrics.scale
    },
    workArea,
    dockSize
  );
}

/** Keeps the whole collapsed window on screen. */
export function clampCollapsedBallCenter(
  center: Point,
  workArea: Area,
  dockSize: number = DEFAULT_DOCK_SIZE
): Point {
  const half = dockMetrics(dockSize).collapsedSize / 2;
  const minX = workArea.x + half;
  const maxX = workArea.x + workArea.width - half;
  const minY = workArea.y + half;
  const maxY = workArea.y + workArea.height - half;

  return {
    x: clampNumber(center.x, minX, maxX),
    y: clampNumber(center.y, minY, maxY)
  };
}

export function computeCollapsedBounds(
  ballCenter: Point,
  dockSize: number = DEFAULT_DOCK_SIZE
): {
  bounds: WindowBounds;
  ball: Point;
} {
  const metrics = dockMetrics(dockSize);
  const half = metrics.collapsedSize / 2;
  const x = Math.round(ballCenter.x - half);
  const y = Math.round(ballCenter.y - half);
  return {
    bounds: { x, y, width: metrics.collapsedSize, height: metrics.collapsedSize },
    // May differ by up to 0.5px from the requested centre, keeping the ball stable.
    ball: { x: ballCenter.x - x, y: ballCenter.y - y }
  };
}

/**
 * Computes an expanded window whose transparent surroundings open toward the
 * screen centre while the ball stays at the same screen position.
 */
export function computeExpandedLayout(
  ballCenter: Point,
  workArea: Area,
  dockSize: number = DEFAULT_DOCK_SIZE
): { bounds: WindowBounds; layout: OverlayLayout } {
  const metrics = dockMetrics(dockSize);
  const width = Math.min(
    metrics.expandedWidth,
    Math.max(metrics.collapsedSize, Math.round(workArea.width))
  );
  const height = Math.min(
    metrics.expandedHeight,
    Math.max(metrics.collapsedSize, Math.round(workArea.height))
  );

  const horizontal: 'left' | 'right' =
    ballCenter.x < workArea.x + workArea.width / 2 ? 'left' : 'right';
  const vertical: 'top' | 'bottom' =
    ballCenter.y < workArea.y + workArea.height / 2 ? 'top' : 'bottom';

  const slotX =
    horizontal === 'left'
      ? metrics.edgeMargin + metrics.ballRadius
      : width - metrics.edgeMargin - metrics.ballRadius;
  const slotY =
    vertical === 'top'
      ? metrics.edgeMargin + metrics.ballRadius
      : height - metrics.edgeMargin - metrics.ballRadius;

  const minX = workArea.x;
  const maxX = workArea.x + workArea.width - width;
  const minY = workArea.y;
  const maxY = workArea.y + workArea.height - height;

  const rawX = ballCenter.x - slotX;
  const rawY = ballCenter.y - slotY;

  const x = Math.round(
    maxX >= minX ? clampNumber(rawX, minX, maxX) : workArea.x + (workArea.width - width) / 2
  );
  const y = Math.round(
    maxY >= minY ? clampNumber(rawY, minY, maxY) : workArea.y + (workArea.height - height) / 2
  );

  const ballX = clampNumber(ballCenter.x - x, metrics.ballRadius, width - metrics.ballRadius);
  const ballY = clampNumber(ballCenter.y - y, metrics.ballRadius, height - metrics.ballRadius);

  return {
    bounds: { x, y, width, height },
    layout: {
      width,
      height,
      ballX,
      ballY,
      corner: { horizontal, vertical }
    }
  };
}

/* -------------------------------------------------------------------------- */
/*                               Letter glyphs                                */
/* -------------------------------------------------------------------------- */

export function isHanCharacter(ch: string): boolean {
  const code = ch.codePointAt(0);
  if (code === undefined) return false;
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff)
  );
}

/**
 * Normalises a generated-glyph text: 1–4 English letters (uppercase) or
 * 1–2 Chinese characters. Mixing scripts resolves to the Chinese characters.
 */
export function normalizeGlyphText(raw: string): string {
  const chars = Array.from(raw);
  const han = chars.filter(isHanCharacter).slice(0, 2).join('');
  if (han) return han;
  return chars
    .filter((ch) => /[A-Za-z]/.test(ch))
    .slice(0, 4)
    .join('')
    .toUpperCase();
}

export function isValidGlyphText(text: string): boolean {
  if (/^[A-Z]{1,4}$/.test(text)) return true;
  const chars = Array.from(text);
  return chars.length >= 1 && chars.length <= 2 && chars.every(isHanCharacter);
}

export function hashGlyphText(text: string): number {
  const normalized = normalizeGlyphText(text);
  if (/^[A-Z]{2}$/.test(normalized)) {
    // Preserve the original two-letter hash so existing emblems (e.g. SI) keep their style.
    const a = normalized.charCodeAt(0);
    const b = normalized.charCodeAt(1);
    return ((a - 65) * 26 + (b - 65) + a * 7 + b * 13) | 0;
  }
  let hash = 0x811c9dc5;
  for (const ch of normalized) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash | 0;
}

export function defaultGlyphStyle(text: string): number {
  const normalized = normalizeGlyphText(text);
  if (!normalized) return 0;
  return Math.abs(hashGlyphText(normalized)) % LETTER_STYLE_COUNT;
}

export {
  isLegacyGlyphStyle,
  nextGlyphStyle,
  normalizeGlyphStyle,
  randomGlyphStyle
};

/* -------------------------------------------------------------------------- */
/*                              Script detection                              */
/* -------------------------------------------------------------------------- */

const SCRIPT_EXTENSIONS = new Set([
  'bat',
  'cmd',
  'ps1',
  'psm1',
  'psd1',
  'vbs',
  'vbe',
  'js',
  'mjs',
  'cjs',
  'jse',
  'wsf',
  'wsh',
  'msc',
  'hta',
  'py',
  'pyw',
  'sh',
  'bash',
  'zsh',
  'fish',
  'rb',
  'pl',
  'pm',
  'php',
  'lua',
  'ahk',
  'au3',
  'tcl',
  'r'
]);

const SCRIPT_HOSTS = new Set([
  'powershell',
  'pwsh',
  'cmd',
  'node',
  'nodejs',
  'deno',
  'bun',
  'tsx',
  'ts-node',
  'python',
  'pythonw',
  'python3',
  'py',
  'ruby',
  'perl',
  'php',
  'lua',
  'bash',
  'sh',
  'zsh',
  'fish',
  'wsl',
  'wscript',
  'cscript',
  'mshta',
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'bat'
]);

function cleanToken(value: string): string {
  return value.trim().replace(/^["']+|["']+$/g, '');
}

function tokenExtension(value: string): string {
  const clean = cleanToken(value);
  const match = /\.([A-Za-z0-9]+)$/.exec(clean);
  return match ? match[1].toLowerCase() : '';
}

function programHost(value: string): string {
  const clean = cleanToken(value).replace(/\\/g, '/');
  const base = clean.slice(clean.lastIndexOf('/') + 1);
  return base.replace(/\.[^.]+$/, '').toLowerCase();
}

/**
 * True when a button launches a script rather than a GUI/regular program:
 * direct script files (.bat / .cmd / .ps1 / .py / .js / …), a script host such
 * as PowerShell, cmd, Node or Python (including inline `-Command` / `-e`), or
 * an argument that points at a script file. Used to show a completion toast.
 */
export function isScriptTask(button: Pick<ActionButton, 'program' | 'args'>): boolean {
  const program = button.program.trim();
  if (!program) return false;
  if (SCRIPT_EXTENSIONS.has(tokenExtension(program))) return true;
  if (SCRIPT_HOSTS.has(programHost(program))) return true;
  for (const arg of button.args ?? []) {
    if (!arg) continue;
    const clean = cleanToken(arg);
    if (!clean || clean.startsWith('-')) continue;
    if (SCRIPT_EXTENSIONS.has(tokenExtension(clean))) return true;
  }
  return false;
}

/** Suggests valid glyph text from a button name: Latin initials first, then Han characters. */
export function suggestGlyphText(name: string): string {
  const latin = normalizeGlyphText(
    Array.from(name)
      .filter((ch) => /[A-Za-z]/.test(ch))
      .join('')
  );
  if (latin) return latin;
  const han = Array.from(name)
    .filter(isHanCharacter)
    .slice(0, 2)
    .join('');
  return han || 'AB';
}

/* ------------------------------ log limits ------------------------------- */

export function logLimitBytes(maxMB: number): number {
  const clamped = clampNumber(
    Number.isFinite(maxMB) ? maxMB : LOG_MAX_BYTES / (1024 * 1024),
    LOG_MIN_MB,
    LOG_MAX_MB
  );
  return Math.round(clamped * 1024 * 1024);
}

/* -------------------------------------------------------------------------- */
/*                                  Log paths                                 */
/* -------------------------------------------------------------------------- */

export function isAbsolutePathLike(value: string): boolean {
  const trimmed = value.trim();
  return (
    /^[A-Za-z]:[\\/]/.test(trimmed) ||
    trimmed.startsWith('\\\\') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/')
  );
}

export function sanitizeLogBase(name: string): string {
  let result = Array.from(name.trim())
    .filter((char) => !/[<>:"/\\|?*\u0000-\u001f]/.test(char))
    .join('')
    .replace(/\s+/g, '-')
    .replace(/^[.\-\s]+|[.\-\s]+$/g, '');

  if (!result) result = 'button';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(result)) result = `log-${result}`;
  if (result.length > 48) result = result.slice(0, 48).replace(/[.\-\s]+$/g, '');
  return result || 'button';
}

export function joinPath(dir: string, fileName: string): string {
  const trimmed = dir.trim();
  if (!trimmed) return fileName;
  const hasBackslash = trimmed.includes('\\');
  const hasSlash = trimmed.includes('/');
  const separator = hasBackslash && !hasSlash ? '\\' : hasBackslash && hasSlash ? '\\' : '/';
  const base = trimmed.replace(/[\\/]+$/, '');
  return `${base}${separator}${fileName}`;
}

export interface LogTarget {
  directory: string;
  fileName: string;
  path: string;
}

export function resolveLogTarget(button: Pick<ActionButton, 'name' | 'cwd' | 'logDir'>): LogTarget {
  const directory = button.logDir.trim() || button.cwd.trim();
  const fileName = `${sanitizeLogBase(button.name)}.log`;
  return { directory, fileName, path: joinPath(directory, fileName) };
}

export function logArchivePaths(logPath: string): string[] {
  return Array.from({ length: LOG_BACKUPS }, (_, index) => `${logPath}.${index + 1}`);
}

/* -------------------------------------------------------------------------- */
/*                                 Validation                                 */
/* -------------------------------------------------------------------------- */

export interface ValidationResult {
  valid: boolean;
  globalErrors: string[];
  buttonErrors: Record<string, string[]>;
  errorCount: number;
}

export function validateButton(
  button: ActionButton,
  allButtons: ActionButton[]
): string[] {
  const errors: string[] = [];
  const name = button.name.trim();

  if (!name) {
    errors.push('请填写按钮名称');
  } else {
    const duplicates = allButtons.filter(
      (other) => other.id !== button.id && other.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (duplicates.length > 0) {
      errors.push('按钮名称不能与其他按钮重复，名称也决定日志文件名');
    }
  }

  if (!button.program.trim()) {
    errors.push('请填写要执行的程序或命令');
  }

  if (!button.cwd.trim()) {
    errors.push('请填写工作目录');
  } else if (!isAbsolutePathLike(button.cwd)) {
    errors.push('工作目录需要填写完整路径，例如 C:\\Tools\\my-app');
  }

  if (button.logDir.trim() && !isAbsolutePathLike(button.logDir)) {
    errors.push('自定义日志目录需要填写完整路径，或留空以使用工作目录');
  }

  if (button.icon.type === 'letters') {
    if (!isValidGlyphText(button.icon.letters)) {
      errors.push('文字图案需要输入 1–4 个英文字母，或 1–2 个中文字');
    }
  }

  if (button.logEnabled !== false) {
    if (
      typeof button.logMaxMB !== 'number' ||
      !Number.isFinite(button.logMaxMB) ||
      button.logMaxMB < LOG_MIN_MB ||
      button.logMaxMB > LOG_MAX_MB
    ) {
      errors.push(`日志文件大小上限需要在 ${LOG_MIN_MB}–${LOG_MAX_MB} MB 之间`);
    }
  }

  return errors;
}

export function validateConfig(config: Pick<DockConfig, 'buttons'>): ValidationResult {
  const globalErrors: string[] = [];
  const buttonErrors: Record<string, string[]> = {};
  let errorCount = 0;

  if (config.buttons.length > MAX_BUTTONS) {
    globalErrors.push(`最多只能配置 ${MAX_BUTTONS} 个按钮`);
    errorCount += 1;
  }

  for (const button of config.buttons) {
    const errors = validateButton(button, config.buttons);
    if (errors.length > 0) {
      buttonErrors[button.id] = errors;
      errorCount += errors.length;
    }
  }

  return {
    valid: errorCount === 0,
    globalErrors,
    buttonErrors,
    errorCount
  };
}

/* -------------------------------------------------------------------------- */
/*                                  Formatting                                */
/* -------------------------------------------------------------------------- */

export function formatBytes(bytes: number): string {
  const value = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (value < 1024) return `${Math.round(value)} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export function toSettingsPayload(config: DockConfig): SettingsPayload {
  return {
    theme: config.theme,
    logo: config.logo,
    ballShape: config.ballShape,
    dockSize: config.dockSize,
    buttons: config.buttons,
    preferences: config.preferences
  };
}

export { LOG_MAX_BYTES as LOG_LIMIT_BYTES };
