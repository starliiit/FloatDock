import type { ReactNode } from 'react';
import type { BuiltinIconName, IconConfig } from '@shared/types';
import { LetterMark } from './LetterMark';

const GLYPHS: Record<BuiltinIconName, ReactNode> = {
  terminal: (
    <>
      <path d="m5.5 7.5 4.8 4.5-4.8 4.5" />
      <path d="M12.6 16.5h6" />
    </>
  ),
  folder: (
    <path d="M3.5 7.4a2 2 0 0 1 2-2h3.6l2.1 2.4h7.3a2 2 0 0 1 2 2v6.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M3.6 12h16.8" />
      <path d="M12 3.6c2.3 2.3 3.5 5.1 3.5 8.4s-1.2 6.1-3.5 8.4c-2.3-2.3-3.5-5.1-3.5-8.4S9.7 5.9 12 3.6Z" />
    </>
  ),
  music: (
    <>
      <path d="M9.2 17.6V6.4l9.4-2v10.8" />
      <circle cx="6.7" cy="17.7" r="2.5" />
      <circle cx="16.1" cy="15.4" r="2.5" />
    </>
  ),
  camera: (
    <>
      <path d="M4.2 8.5h3l1.5-2.1h6.6l1.5 2.1h3a1.2 1.2 0 0 1 1.2 1.2v8.2a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 17.9V9.7a1.2 1.2 0 0 1 1.2-1.2Z" />
      <circle cx="12" cy="13.6" r="3.3" />
    </>
  ),
  code: (
    <>
      <path d="m8.4 7.2-5 4.8 5 4.8" />
      <path d="m15.6 7.2 5 4.8-5 4.8" />
      <path d="m13.6 4.4-3.2 15.2" />
    </>
  ),
  rocket: (
    <>
      <path d="M12 3.2c3.2 2.3 4.9 5.5 4.9 9 0 2.1-.7 4-1.9 5.6H9c-1.2-1.6-1.9-3.5-1.9-5.6 0-3.5 1.7-6.7 4.9-9Z" />
      <circle cx="12" cy="10.1" r="1.6" />
      <path d="M9.1 18.2 7.2 20.8M14.9 18.2l1.9 2.6M9.6 15.6 7.3 14.2M14.4 15.6l2.3-1.4" />
    </>
  ),
  note: (
    <>
      <path d="M6 3.6h8.8l3.7 3.8v13H6Z" />
      <path d="M14.5 3.6v4h4M9.2 12h5.8M9.2 15.4h4.2" />
    </>
  ),
  download: (
    <>
      <path d="M12 4.2v10.6m0 0-4-4m4 4 4-4" />
      <path d="M4.6 19.4h14.8" />
    </>
  ),
  cloud: (
    <path d="M7.6 18.5a4.2 4.2 0 0 1-.6-8.35 5.7 5.7 0 0 1 10.95-1.2 4.8 4.8 0 0 1-.55 9.55Z" />
  ),
  gamepad: (
    <>
      <path d="M7.7 8.1h8.6a4.4 4.4 0 0 1 4.3 5.3l-.65 3a2.25 2.25 0 0 1-3.95 1l-1.25-1.5H9.25L8 17.4a2.25 2.25 0 0 1-3.95-1l-.65-3a4.4 4.4 0 0 1 4.3-5.3Z" />
      <path d="M8.1 10.8V14M6.45 12.4h3.3M15.5 11.3h.01M17.2 13.2h.01" />
    </>
  ),
  wrench: (
    <>
      <path d="M14.6 6.3a4.2 4.2 0 0 0 5.2 5.2l-8.9 8.9a2 2 0 0 1-2.8-2.8l8.9-8.9a4.2 4.2 0 0 1-2.4-2.4Z" />
      <path d="m7.4 16.9 1.6 1.6" />
    </>
  ),
  mail: (
    <>
      <rect x="3.5" y="5.6" width="17" height="12.8" rx="2.2" />
      <path d="m4.8 7.6 7.2 5.7 7.2-5.7" />
    </>
  ),
  chat: (
    <>
      <path d="M5.2 5.6h13.6A1.7 1.7 0 0 1 20.5 7.3v8.2a1.7 1.7 0 0 1-1.7 1.7h-6.4L8 20.4v-3.2H5.2a1.7 1.7 0 0 1-1.7-1.7V7.3a1.7 1.7 0 0 1 1.7-1.7Z" />
      <path d="M8.2 10.4h.01M12 10.4h.01M15.8 10.4h.01" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.6" width="16" height="14" rx="2.2" />
      <path d="M4 10.3h16M8.5 3.6v4M15.5 3.6v4" />
      <path d="M8.5 14.1h.01M12 14.1h.01M15.5 14.1h.01" />
    </>
  ),
  bolt: <path d="M13.1 2.9 5.4 13h5.4l-1 8.1L18.6 11h-5.5z" />
};

export interface ActionGlyphProps {
  icon: IconConfig;
  className?: string;
}

/** Renders a built-in line icon or a generated two-letter emblem. */
export function ActionGlyph({ icon, className = '' }: ActionGlyphProps): React.JSX.Element {
  if (icon.type === 'letters') {
    return <LetterMark letters={icon.letters} style={icon.style} className={className} />;
  }
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {GLYPHS[icon.name] ?? GLYPHS.rocket}
    </svg>
  );
}
