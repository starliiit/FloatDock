import type { ReactNode } from 'react';
import type { LogoId } from '@shared/types';

const ACCENT = 'var(--mark-accent, currentColor)';

const LOGO_DRAWINGS: Record<LogoId, ReactNode> = {
  // Current mark: an open orbit arc with a floating dot finishing the circle.
  orbit: (
    <>
      <path d="M12 4.8A7.2 7.2 0 1 0 19.2 12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="16.55" cy="7.45" r="2.75" fill={ACCENT} />
    </>
  ),
  // The orbit idea translated to a rounded rectangle with a corner gap.
  squircle: (
    <>
      <path
        d="M13.4 4.9H9.5A4.6 4.6 0 0 0 4.9 9.5v5A4.6 4.6 0 0 0 9.5 19h5a4.6 4.6 0 0 0 4.6-4.6v-3.9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="17.15" cy="6.85" r="2.65" fill={ACCENT} />
    </>
  )
};

export interface LogoGlyphProps {
  logo: LogoId;
  className?: string;
}

export function LogoGlyph({ logo, className = '' }: LogoGlyphProps): React.JSX.Element {
  return (
    <svg
      className={className}
      data-logo={logo}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {LOGO_DRAWINGS[logo] ?? LOGO_DRAWINGS.orbit}
    </svg>
  );
}
