import type { CSSProperties } from 'react';
import { LETTER_STYLE_COUNT } from '@shared/constants';
import {
  buildGlyphRecipe,
  glyphFontSize,
  normalizeGlyphStyle,
  type GlyphCorner,
  type GlyphDecoSpec,
  type GlyphPatternSpec
} from '@shared/glyph-style';
import { isHanCharacter, normalizeGlyphText } from '@shared/logic';

interface Palette {
  bg: string;
  fg: string;
  accent: string;
  onAccent: string;
  soft: string;
}

/** The six curated built-in palettes (styles 0–5). */
const PALETTES: Palette[] = [
  { bg: '#1b2742', fg: '#ffffff', accent: '#ffcf5c', onAccent: '#1b1204', soft: 'rgba(255,255,255,.22)' },
  { bg: '#f2e3cd', fg: '#26180e', accent: '#ff7a45', onAccent: '#200c02', soft: 'rgba(38,24,14,.16)' },
  { bg: '#d5ee5b', fg: '#10130a', accent: '#ff6a3d', onAccent: '#1a0c05', soft: 'rgba(16,19,10,.2)' },
  { bg: '#3152f0', fg: '#ffffff', accent: '#ffb4d8', onAccent: '#2c0f23', soft: 'rgba(255,255,255,.24)' },
  { bg: '#ffb5c8', fg: '#34101f', accent: '#fff1c9', onAccent: '#34101f', soft: 'rgba(52,16,31,.18)' },
  { bg: '#edeae1', fg: '#111111', accent: '#e63324', onAccent: '#ffffff', soft: 'rgba(17,17,17,.14)' }
];

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function cornerStyle(corner: GlyphCorner, inset: number): CSSProperties {
  const style: CSSProperties = {};
  if (corner[0] === 't') style.top = `${inset}cqw`;
  else style.bottom = `${inset}cqw`;
  if (corner[1] === 'l') style.left = `${inset}cqw`;
  else style.right = `${inset}cqw`;
  return style;
}

function decoStyle(spec: GlyphDecoSpec): CSSProperties {
  return {
    ...cornerStyle(spec.corner, spec.inset),
    width: `${spec.width}cqw`,
    height: `${spec.height}cqw`,
    transform: spec.rotate ? `rotate(${spec.rotate}deg)` : undefined,
    '--deco-stroke': `${spec.stroke}cqw`
  } as CSSProperties;
}

const WASH_POSITION: Record<GlyphCorner, string> = {
  tl: '0% 0%',
  tr: '100% 0%',
  bl: '0% 100%',
  br: '100% 100%'
};

function patternStyle(pattern: GlyphPatternSpec): CSSProperties {
  switch (pattern.kind) {
    case 'stripes': {
      const end = round1(pattern.cell + pattern.stroke);
      return {
        backgroundImage: `repeating-linear-gradient(${pattern.angle}deg, transparent 0 ${pattern.cell}cqw, var(--lm-soft) ${pattern.cell}cqw ${end}cqw)`
      };
    }
    case 'dots': {
      const fade = round1(pattern.stroke + 0.5);
      return {
        backgroundImage: `radial-gradient(circle, var(--lm-soft) 0 ${pattern.stroke}cqw, transparent ${fade}cqw)`,
        backgroundSize: `${pattern.cell}cqw ${pattern.cell}cqw`
      };
    }
    case 'grid': {
      return {
        backgroundImage: `linear-gradient(var(--lm-soft) ${pattern.stroke}cqw, transparent ${pattern.stroke}cqw), linear-gradient(90deg, var(--lm-soft) ${pattern.stroke}cqw, transparent ${pattern.stroke}cqw)`,
        backgroundSize: `${pattern.cell}cqw ${pattern.cell}cqw`
      };
    }
    case 'wash': {
      const fade = round1(pattern.washRadius + 10);
      return {
        backgroundImage: `radial-gradient(circle at ${WASH_POSITION[pattern.washCorner]}, var(--lm-soft) 0 ${pattern.washRadius}%, transparent ${fade}%)`
      };
    }
    default:
      return {};
  }
}

export interface LetterMarkProps {
  letters: string;
  /**
   * 0–5 select the six curated built-in compositions; any integer >= 6 selects
   * a deterministic procedural composition (unbounded combinations).
   */
  style: number;
  className?: string;
}

/**
 * Deterministic generated glyph. Accepts 1–4 English letters or 1–2 Chinese
 * characters. Built-in and procedural styles share the same component so the
 * mark scales identically in previews, lists and dock tiles.
 */
export function LetterMark({ letters, style, className = '' }: LetterMarkProps): React.JSX.Element {
  const text = normalizeGlyphText(letters);
  const display = text || '?';
  const chars = Array.from(display);
  const length = Math.min(4, chars.length);
  const script = isHanCharacter(chars[0] ?? 'A') ? 'han' : 'latin';
  const numeric = normalizeGlyphStyle(style);

  if (numeric < LETTER_STYLE_COUNT) {
    const variant = numeric;
    const palette = PALETTES[variant % PALETTES.length];
    const variables = {
      '--lm-bg': palette.bg,
      '--lm-fg': palette.fg,
      '--lm-accent': palette.accent,
      '--lm-on-accent': palette.onAccent,
      '--lm-soft': palette.soft
    } as CSSProperties;

    return (
      <span
        className={`letter-mark lm-${variant} ${className}`.trim()}
        style={variables}
        data-script={script}
        data-len={length}
        data-kind="legacy"
        data-style={variant}
        role="img"
        aria-label={`文字图案 ${text || '未填写'}`}
      >
        <span className="lm__deco lm__deco--a" aria-hidden="true" />
        <span className="lm__deco lm__deco--b" aria-hidden="true" />
        <span className="lm__text" aria-hidden="true">
          {display}
        </span>
      </span>
    );
  }

  const recipe = buildGlyphRecipe(numeric);
  const fontSize = glyphFontSize(script, length, recipe.layout, recipe.fontScale);
  const variables = {
    '--lm-bg': recipe.palette.bg,
    '--lm-fg': recipe.palette.fg,
    '--lm-accent': recipe.palette.accent,
    '--lm-on-accent': '#0b0d12',
    '--lm-soft': recipe.palette.soft,
    '--lm-fs': `${fontSize}cqw`,
    '--lm-rot': `${recipe.rotation}deg`
  } as CSSProperties;

  return (
    <span
      className={`letter-mark lm-random ${className}`.trim()}
      style={variables}
      data-script={script}
      data-len={length}
      data-kind="procedural"
      data-style={numeric}
      data-layout={recipe.layout}
      data-accent={recipe.accent.kind}
      data-secondary={recipe.secondary.kind}
      data-secondary-tone={recipe.secondary.tone}
      role="img"
      aria-label={`文字图案 ${text || '未填写'}`}
    >
      <span className="lm__deco lm__deco--c" aria-hidden="true" style={patternStyle(recipe.pattern)} />
      <span className="lm__deco lm__deco--a" aria-hidden="true" style={decoStyle(recipe.accent)} />
      <span className="lm__deco lm__deco--b" aria-hidden="true" style={decoStyle(recipe.secondary)} />
      <span className="lm__text" aria-hidden="true">
        {display}
      </span>
    </span>
  );
}
