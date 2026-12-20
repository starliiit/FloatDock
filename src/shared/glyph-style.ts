/**
 * Constrained procedural glyph compositions.
 *
 * Styles 0–5 are the curated built-in compositions handled by LetterMark's CSS.
 * Any integer style >= 6 is expanded deterministically into a recipe:
 *   1. a palette derived from a curated base scheme with small HSL jitter and a
 *      guaranteed foreground/background contrast (>= 4.5:1, WCAG AA);
 *   2. one of nine text anchors with bounded padding so the text always stays
 *      inside a safe zone, with bounded font-size jitter (0.95–1.02) and a tiny
 *      rotation (±4.5°);
 *   3. a subtle low-alpha background pattern (soft colour only);
 *   4. a main accent shape tucked into a corner away from the text anchor, and
 *      a small secondary mark in another safe corner.
 *
 * The result is an unbounded family of deterministic styles that remain legible.
 */

export interface GlyphPalette {
  bg: string;
  fg: string;
  accent: string;
  soft: string;
}

export type GlyphCorner = 'tl' | 'tr' | 'bl' | 'br';

export const GLYPH_LAYOUTS = [
  'center',
  'bottom-left',
  'bottom-right',
  'top-left',
  'top-right',
  'left',
  'right',
  'top',
  'bottom'
] as const;

export type GlyphTextLayout = (typeof GLYPH_LAYOUTS)[number];

export interface GlyphDecoSpec {
  kind: 'circle' | 'ring' | 'square' | 'pill' | 'dot' | 'bar';
  corner: GlyphCorner;
  width: number;
  height: number;
  inset: number;
  rotate: number;
  stroke: number;
  tone: 'accent' | 'soft';
}

export interface GlyphPatternSpec {
  kind: 'none' | 'stripes' | 'dots' | 'grid' | 'wash';
  angle: number;
  cell: number;
  stroke: number;
  washCorner: GlyphCorner;
  washRadius: number;
}

export interface GlyphRecipe {
  index: number;
  palette: GlyphPalette;
  layout: GlyphTextLayout;
  rotation: number;
  fontScale: number;
  pattern: GlyphPatternSpec;
  accent: GlyphDecoSpec;
  secondary: GlyphDecoSpec;
}

/* -------------------------------------------------------------------------- */
/*                                  colour                                    */
/* -------------------------------------------------------------------------- */

type Rgb = [number, number, number];
interface Hsl {
  h: number;
  s: number;
  l: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const value = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgbToHex([r, g, b]: Rgb): string {
  const toHex = (channel: number): string =>
    Math.round(clamp(channel, 0, 255)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsl([r, g, b]: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const delta = max - min;
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / delta + 2) / 6;
  else h = ((rn - gn) / delta + 4) / 6;
  return { h: h * 360, s: s * 100, l: l * 100 };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hue = ((h % 360) + 360) % 360 / 360;
  const sat = clamp(s, 0, 100) / 100;
  const light = clamp(l, 0, 100) / 100;
  if (sat === 0) {
    const channel = light * 255;
    return [channel, channel, channel];
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const channel = (t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255];
}

function hslToHex(hsl: Hsl): string {
  return rgbToHex(hslToRgb(hsl));
}

function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexToRgb(hexA));
  const lumB = relativeLuminance(hexToRgb(hexB));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function contrastHsl(hsl: Hsl, otherHex: string): number {
  return contrastRatio(hslToHex(hsl), otherHex);
}

/** Pushes a colour's lightness toward black or white until it reaches `minRatio`. */
function walkLightness(hsl: Hsl, otherHex: string, minRatio: number, darken: boolean): Hsl | null {
  for (let step = 0; step <= 100; step += 1) {
    const l = darken ? Math.max(0, hsl.l - step) : Math.min(100, hsl.l + step);
    const candidate = { ...hsl, l };
    if (contrastHsl(candidate, otherHex) >= minRatio) return candidate;
  }
  return null;
}

function ensureContrast(hsl: Hsl, otherHex: string, minRatio: number, preferDarken: boolean): Hsl {
  if (contrastHsl(hsl, otherHex) >= minRatio) return hsl;
  const preferred = walkLightness(hsl, otherHex, minRatio, preferDarken);
  if (preferred) return preferred;
  const opposite = walkLightness(hsl, otherHex, minRatio, !preferDarken);
  if (opposite) return opposite;
  // Neither extreme reaches the target: keep the extreme with more contrast.
  const dark = { ...hsl, l: 0 };
  const light = { ...hsl, l: 100 };
  return contrastHsl(dark, otherHex) >= contrastHsl(light, otherHex) ? dark : light;
}

function jitterHsl(baseHex: string, rng: Rng, dh: number, ds: number, dl: number): Hsl {
  const hsl = rgbToHsl(hexToRgb(baseHex));
  return {
    h: hsl.h + (rng() * 2 - 1) * dh,
    s: clamp(hsl.s + (rng() * 2 - 1) * ds, 0, 100),
    l: clamp(hsl.l + (rng() * 2 - 1) * dl, 0, 100)
  };
}

/* -------------------------------------------------------------------------- */
/*                                base palettes                               */
/* -------------------------------------------------------------------------- */

/** Curated, recognisable colour schemes used as the jitter base. */
export const BASE_PALETTES: { bg: string; fg: string; accent: string }[] = [
  { bg: '#1b2742', fg: '#ffffff', accent: '#ffcf5c' }, // navy / amber
  { bg: '#f2e3cd', fg: '#26180e', accent: '#e8663a' }, // cream / terracotta
  { bg: '#d5ee5b', fg: '#10130a', accent: '#ff6a3d' }, // lime / ink / orange
  { bg: '#3152f0', fg: '#ffffff', accent: '#ffb4d8' }, // cobalt / pink
  { bg: '#ffb5c8', fg: '#34101f', accent: '#6d4df2' }, // blush / violet
  { bg: '#edeae1', fg: '#111111', accent: '#e63324' }, // swiss off-white / red
  { bg: '#143d2b', fg: '#f3fff7', accent: '#84f0b1' }, // forest / mint
  { bg: '#3b1d47', fg: '#fff4fb', accent: '#ffb38a' }, // plum / peach
  { bg: '#0e4d5c', fg: '#ffffff', accent: '#ff7a66' }, // teal / coral
  { bg: '#efe3c8', fg: '#1b1a3a', accent: '#3d55c8' }, // sand / indigo
  { bg: '#1d1f24', fg: '#f8f8f4', accent: '#e8ff47' }, // charcoal / neon
  { bg: '#bfe3ff', fg: '#0c2340', accent: '#ff7a1a' }, // sky / orange
  { bg: '#2a1729', fg: '#ffeef6', accent: '#ffb03a' }, // aubergine / gold
  { bg: '#d7e4d2', fg: '#16261b', accent: '#d9623a' }, // sage / clay
  { bg: '#3a4658', fg: '#f1f6ff', accent: '#b8f25c' }, // slate / lime
  { bg: '#e7b93c', fg: '#191408', accent: '#175c63' }  // mustard / deep teal
];

/* -------------------------------------------------------------------------- */
/*                                   PRNG                                     */
/* -------------------------------------------------------------------------- */

type Rng = () => number;

function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedForStyle(index: number): number {
  const normalized = normalizeGlyphStyle(index);
  const low = normalized >>> 0;
  const high = Math.floor(normalized / 4294967296) >>> 0;
  let x = (low ^ Math.imul(high, 0x9e3779b1) ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

function rand(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min);
}

function pick<T>(rng: Rng, values: readonly T[]): T {
  return values[Math.min(values.length - 1, Math.floor(rng() * values.length))];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/* -------------------------------------------------------------------------- */
/*                                  recipes                                   */
/* -------------------------------------------------------------------------- */

const CORNER_LAYOUTS: ReadonlySet<GlyphTextLayout> = new Set([
  'bottom-left',
  'bottom-right',
  'top-left',
  'top-right'
]);

const ACCENT_CORNERS: Record<GlyphTextLayout, GlyphCorner[]> = {
  center: ['tl', 'tr', 'bl', 'br'],
  left: ['tr', 'br'],
  right: ['tl', 'bl'],
  top: ['bl', 'br'],
  bottom: ['tl', 'tr'],
  'bottom-left': ['tr'],
  'bottom-right': ['tl'],
  'top-left': ['br'],
  'top-right': ['bl']
};

/** Corners that stay clear of both the text anchor and the main accent shape. */
const SECONDARY_CORNERS: Record<GlyphTextLayout, GlyphCorner[]> = {
  center: ['tl', 'tr', 'bl', 'br'],
  left: ['tl', 'bl'],
  right: ['tr', 'br'],
  top: ['tl', 'tr'],
  bottom: ['bl', 'br'],
  'bottom-left': ['tl', 'br'],
  'bottom-right': ['tr', 'bl'],
  'top-left': ['tl', 'br'],
  'top-right': ['tr', 'bl']
};

const ALL_CORNERS: GlyphCorner[] = ['tl', 'tr', 'bl', 'br'];

function buildPalette(rng: Rng): GlyphPalette {
  const base = pick(rng, BASE_PALETTES);
  const bgHsl = jitterHsl(base.bg, rng, 5, 4, 3);
  const bg = hslToHex(bgHsl);
  const bgLum = relativeLuminance(hexToRgb(bg));
  const darkenFg = bgLum > 0.4;

  const fgHsl = jitterHsl(base.fg, rng, 4, 3, 3);
  const fg = hslToHex(ensureContrast(fgHsl, bg, 4.5, darkenFg));

  const accentHsl = jitterHsl(base.accent, rng, 10, 6, 4);
  const accent = hslToHex(ensureContrast(accentHsl, bg, 2.1, bgLum > 0.35));

  const [r, g, b] = hexToRgb(fg);
  const alpha = round2(rand(rng, 0.13, 0.2));
  const soft = `rgba(${r}, ${g}, ${b}, ${alpha})`;

  return { bg, fg, accent, soft };
}

function buildPattern(rng: Rng): GlyphPatternSpec {
  const roll = rng();
  const kind: GlyphPatternSpec['kind'] =
    roll < 0.12 ? 'none' : roll < 0.36 ? 'stripes' : roll < 0.58 ? 'dots' : roll < 0.76 ? 'grid' : 'wash';
  if (kind === 'stripes') {
    const direction = rng() < 0.5 ? -1 : 1;
    return {
      kind,
      angle: round1(direction * rand(rng, 22, 38)),
      cell: round1(rand(rng, 17, 23)),
      stroke: round1(rand(rng, 7, 11)),
      washCorner: 'tl',
      washRadius: 0
    };
  }
  if (kind === 'dots') {
    return {
      kind,
      angle: 0,
      cell: round1(rand(rng, 16, 23)),
      stroke: round1(rand(rng, 1.7, 2.5)),
      washCorner: 'tl',
      washRadius: 0
    };
  }
  if (kind === 'grid') {
    return {
      kind,
      angle: 0,
      cell: round1(rand(rng, 19, 27)),
      stroke: round1(rand(rng, 1.4, 2.2)),
      washCorner: 'tl',
      washRadius: 0
    };
  }
  if (kind === 'wash') {
    return {
      kind,
      angle: 0,
      cell: 0,
      stroke: 0,
      washCorner: pick(rng, ALL_CORNERS),
      washRadius: round1(rand(rng, 52, 74))
    };
  }
  return { kind: 'none', angle: 0, cell: 0, stroke: 0, washCorner: 'tl', washRadius: 0 };
}

function buildAccent(rng: Rng, layout: GlyphTextLayout, corner: GlyphCorner): GlyphDecoSpec {
  const generous = CORNER_LAYOUTS.has(layout);
  const kind = pick(rng, ['circle', 'ring', 'square', 'pill'] as const);

  if (generous) {
    const inset = round1(rand(rng, -14, -2));
    if (kind === 'pill') {
      const height = round1(rand(rng, 15, 21));
      return {
        kind,
        corner,
        width: round1(rand(rng, 46, 62)),
        height,
        inset: round1(rand(rng, 2, 8)),
        rotate: round1(rand(rng, -42, 42)),
        stroke: 0,
        tone: 'accent'
      };
    }
    const size = round1(rand(rng, 46, 66));
    return {
      kind,
      corner,
      width: size,
      height: size,
      inset,
      rotate: kind === 'square' ? round1(rand(rng, 8, 26)) : 0,
      stroke: kind === 'ring' ? round1(rand(rng, 7, 11)) : 0,
      tone: 'accent'
    };
  }

  // Compact accent for centered / edge-anchored text: stays in the outer corner.
  const inset = round1(rand(rng, 7, 10));
  if (kind === 'pill') {
    return {
      kind: 'pill',
      corner,
      width: round1(rand(rng, 22, 28)),
      height: round1(rand(rng, 7, 9.5)),
      inset,
      rotate: round1(rand(rng, -32, 32)),
      stroke: 0,
      tone: 'accent'
    };
  }
  if (kind === 'square') {
    const size = round1(rand(rng, 16, 21));
    return {
      kind: 'square',
      corner,
      width: size,
      height: size,
      inset,
      rotate: round1(rand(rng, 8, 24)),
      stroke: 0,
      tone: 'accent'
    };
  }
  const size = round1(rand(rng, 20, 26));
  return {
    kind,
    corner,
    width: size,
    height: size,
    inset,
    rotate: 0,
    stroke: kind === 'ring' ? round1(rand(rng, 3, 4.4)) : 0,
    tone: 'accent'
  };
}

function buildSecondary(rng: Rng, layout: GlyphTextLayout, accentCorner: GlyphCorner): GlyphDecoSpec {
  const candidates = SECONDARY_CORNERS[layout].filter((corner) => corner !== accentCorner);
  const pool = candidates.length > 0 ? candidates : SECONDARY_CORNERS[layout];
  const corner = pick(rng, pool);
  const kind = pick(rng, ['dot', 'ring', 'bar'] as const);
  const inset = round1(rand(rng, 7, 11));
  const tone: GlyphDecoSpec['tone'] = rng() < 0.68 ? 'accent' : 'soft';

  if (kind === 'bar') {
    return {
      kind,
      corner,
      width: round1(rand(rng, 13, 20)),
      height: round1(rand(rng, 2.6, 3.6)),
      inset,
      rotate: round1(rand(rng, -34, 34)),
      stroke: 0,
      tone
    };
  }
  const size = round1(rand(rng, 6, 9.5));
  return {
    kind,
    corner,
    width: size,
    height: size,
    inset,
    rotate: 0,
    stroke: kind === 'ring' ? round1(rand(rng, 1.8, 2.4)) : 0,
    tone
  };
}

/** Builds the deterministic recipe for any style index >= 6. */
export function buildGlyphRecipe(style: number): GlyphRecipe {
  const index = normalizeGlyphStyle(style);
  const rng = mulberry32(seedForStyle(index));

  const palette = buildPalette(rng);
  const layout = pick(rng, GLYPH_LAYOUTS);
  const rotation = round1(rand(rng, -4.5, 4.5));
  const fontScale = round2(rand(rng, 0.95, 1.02));
  const pattern = buildPattern(rng);
  const accentCorner = pick(rng, ACCENT_CORNERS[layout]);
  const accent = buildAccent(rng, layout, accentCorner);
  const secondary = buildSecondary(rng, layout, accentCorner);

  return { index, palette, layout, rotation, fontScale, pattern, accent, secondary };
}

/* -------------------------------------------------------------------------- */
/*                              type scale + ids                              */
/* -------------------------------------------------------------------------- */

const FONT_FULL: { latin: number[]; han: number[] } = {
  latin: [0, 56, 46, 35, 28],
  han: [0, 52, 38, 0, 0]
};

const FONT_CONDENSED: { latin: number[]; han: number[] } = {
  latin: [0, 48, 40, 30, 24],
  han: [0, 44, 33, 0, 0]
};

export function glyphFontSize(
  script: 'latin' | 'han',
  length: number,
  layout: GlyphTextLayout,
  fontScale = 1
): number {
  const table = CORNER_LAYOUTS.has(layout) || layout === 'left' || layout === 'right' ? FONT_CONDENSED : FONT_FULL;
  const sizes = table[script];
  const base = sizes[clamp(length, 1, 4)] || (script === 'han' ? 36 : 38);
  return round1(base * fontScale);
}

export function normalizeGlyphStyle(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

export function isLegacyGlyphStyle(style: number): boolean {
  return style >= 0 && style < 6;
}

/** Built-in styles 0–5 are exhausted first, then procedural styles 6, 7, 8… forever. */
export function nextGlyphStyle(style: number): number {
  return normalizeGlyphStyle(style) + 1;
}

/** Picks a random procedural style (>= 6). */
export function randomGlyphStyle(random: () => number = Math.random): number {
  const roll = random();
  const normalized = Number.isFinite(roll) ? clamp(roll, 0, 0.999999999) : 0;
  return 6 + Math.floor(normalized * 999_994);
}
