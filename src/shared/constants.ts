import type { BallShape, BuiltinIconName, BuiltinIconConfig, LogoId, ThemeId } from './types';
import { BUILTIN_ICON_NAMES } from './types';

export const APP_NAME = '浮坞';
export const APP_NAME_EN = 'FloatDock';

/** Default log limit (legacy fixed value) and allowed per-button range in MB. */
export const LOG_MAX_BYTES = 5 * 1024 * 1024;
export const DEFAULT_LOG_MAX_MB = 5;
export const LOG_MIN_MB = 1;
export const LOG_MAX_MB = 100;
export const LOG_BACKUPS = 3;
export const LOG_VIEW_BYTES = 128 * 1024;
export const MAX_BUTTONS = 8;
/** Number of curated built-in glyph compositions; styles >= this are procedural. */
export const LETTER_STYLE_COUNT = 6;

/** Dock size in px = visible ball diameter / tile size at 100%. */
export const DEFAULT_DOCK_SIZE = 68;
export const DOCK_SIZE_MIN = 40;
export const DOCK_SIZE_MAX = 140;

export const OVERLAY = {
  /**
   * Collapsed window size at the default 68px ball. The 36px transparent margin
   * on each side leaves room for the largest theme shadow (new neumorphism
   * hover: 11px offset + 22px blur) so the blur is never clipped into a visible
   * square edge at the transparent window boundary.
   */
  collapsedSize: 140,
  expandedWidth: 460,
  expandedHeight: 432,
  ballSize: 68,
  ballRadius: 34,
  edgeMargin: 56,
  clusterGap: 26,
  tileSize: 68
} as const;

export interface ThemeMeta {
  id: ThemeId;
  index: string;
  name: string;
  nameEn: string;
  tagline: string;
  description: string;
  traits: [string, string, string];
  swatches: [string, string, string];
}

export const THEMES: Record<ThemeId, ThemeMeta> = {
  neu: {
    id: 'neu',
    index: '01',
    name: '新拟态',
    nameEn: 'Neumorphism',
    tagline: '柔和 · 克制 · 可触碰',
    description: '同色系的双向阴影塑造出温润的浮雕感，像一件可以按下的桌面器物。',
    traits: ['同色浮雕', '内凹按压', '雾面质感'],
    swatches: ['#e9edf3', '#ffffff', '#c3cad6']
  },
  swiss: {
    id: 'swiss',
    index: '02',
    name: '瑞士极简',
    nameEn: 'Minimalism & Swiss Style',
    tagline: '秩序 · 网格 · 留白',
    description: '国际主义网格与黑白红的经典搭配，信息清晰，比例严谨，没有多余装饰。',
    traits: ['严格网格', '黑白红', '编号系统'],
    swatches: ['#f7f5ef', '#111111', '#e63324']
  },
  brutal: {
    id: 'brutal',
    index: '03',
    name: '粗野主义',
    nameEn: 'Brutalism',
    tagline: '直白 · 厚重 · 有态度',
    description: '粗黑描边、硬投影与高饱和色块，拒绝圆滑，让工具回到醒目而直接的表达。',
    traits: ['粗黑描边', '硬边投影', '原色碰撞'],
    swatches: ['#ffe500', '#111111', '#ff5ca8']
  }
};

export const THEME_IDS: ThemeId[] = ['neu', 'swiss', 'brutal'];
export const THEME_LIST: ThemeMeta[] = THEME_IDS.map((id) => THEMES[id]);

export const BUILTIN_ICON_LABELS: Record<BuiltinIconName, string> = {
  terminal: '终端',
  folder: '文件夹',
  globe: '浏览器',
  music: '音乐',
  camera: '相机',
  code: '代码',
  rocket: '火箭',
  note: '笔记',
  download: '下载',
  cloud: '云端',
  gamepad: '游戏',
  wrench: '工具',
  mail: '邮件',
  chat: '聊天',
  calendar: '日历',
  bolt: '闪电'
};

export const BUILTIN_ICONS: { name: BuiltinIconName; label: string }[] = BUILTIN_ICON_NAMES.map((name) => ({
  name,
  label: BUILTIN_ICON_LABELS[name]
}));

export const LOGO_IDS: LogoId[] = ['orbit', 'squircle'];

export const LOGOS: Record<LogoId, { id: LogoId; name: string; description: string }> = {
  orbit: { id: 'orbit', name: '轨道', description: '圆弧 + 悬浮圆点' },
  squircle: { id: 'squircle', name: '圆角轨道', description: '圆角矩形版轨道' }
};

export const LOGO_LIST = LOGO_IDS.map((id) => LOGOS[id]);

export const BALL_SHAPES: { id: BallShape; name: string; description: string }[] = [
  { id: 'circle', name: '圆形', description: '经典圆球，适合所有主题' },
  { id: 'rounded', name: '圆角矩形', description: '更像应用图标 / 停靠坞' }
];

/** Old logo ids that are no longer selectable and fall back to `orbit`. */
export const REMOVED_LOGO_IDS = ['stack', 'dock', 'orb'] as const;

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as string[]).includes(value);
}

export function isLogoId(value: unknown): value is LogoId {
  return typeof value === 'string' && (LOGO_IDS as string[]).includes(value);
}

export function isBallShape(value: unknown): value is BallShape {
  return value === 'circle' || value === 'rounded';
}

export function isBuiltinIconName(value: unknown): value is BuiltinIconName {
  return typeof value === 'string' && (BUILTIN_ICON_NAMES as readonly string[]).includes(value);
}

export function makeBuiltinIcon(name: BuiltinIconName = 'rocket'): BuiltinIconConfig {
  return { type: 'builtin', name };
}
