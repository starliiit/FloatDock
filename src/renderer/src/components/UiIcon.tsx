import type { ReactNode } from 'react';

export type UiIconName =
  | 'grid'
  | 'palette'
  | 'logs'
  | 'sliders'
  | 'plus'
  | 'play'
  | 'trash'
  | 'arrowUp'
  | 'arrowDown'
  | 'folder'
  | 'app'
  | 'fileText'
  | 'refresh'
  | 'external'
  | 'check'
  | 'alert'
  | 'info'
  | 'shuffle'
  | 'close'
  | 'chevronRight'
  | 'pin'
  | 'mouse'
  | 'clock'
  | 'gear'
  | 'power'
  | 'rotate'
  | 'sparkles'
  | 'layers'
  | 'keyboard'
  | 'terminal';

const ICONS: Record<UiIconName, ReactNode> = {
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2.1-.9 2.1-1.9 0-.8-.4-1.3-.4-2 0-.9.7-1.6 1.8-1.6h1.9a3.1 3.1 0 0 0 3.1-3.2c-.3-4.8-4.1-8.3-8.5-8.3Z" />
      <circle cx="7.8" cy="11.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="9.8" cy="7.7" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.2" cy="7.2" r="1" fill="currentColor" stroke="none" />
      <circle cx="17.1" cy="10.2" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  logs: (
    <>
      <path d="M5 5.5h14M5 10h14M5 14.5h9M5 19h6" />
      <circle cx="18" cy="17" r="2.4" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2.2" />
      <circle cx="9" cy="17" r="2.2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  play: <path d="M8 5.4v13.2a.6.6 0 0 0 .93.5l10.1-6.6a.6.6 0 0 0 0-1L8.93 4.9A.6.6 0 0 0 8 5.4Z" fill="currentColor" stroke="none" />,
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.1h9.4L17.5 7" />
      <path d="M10 10.6v5.2M14 10.6v5.2" />
    </>
  ),
  arrowUp: <path d="M12 19V5m0 0-5.5 5.5M12 5l5.5 5.5" />,
  arrowDown: <path d="M12 5v14m0 0 5.5-5.5M12 19l-5.5-5.5" />,
  folder: (
    <path d="M3.5 7.4a2 2 0 0 1 2-2h3.6l2.1 2.4h7.3a2 2 0 0 1 2 2v6.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
  ),
  app: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.4" />
      <path d="M3.5 9h17M7 6.8h.01M9.4 6.8h.01" />
    </>
  ),
  fileText: (
    <>
      <path d="M6 3.6h8.5L18 7.2v13.2H6Z" />
      <path d="M14.2 3.6v4h3.8M9 12h6M9 15.5h4.2" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4.5v4.3h-4.3" />
    </>
  ),
  external: (
    <>
      <path d="M13.5 5H19v5.5M19 5l-8 8" />
      <path d="M10 6.5H6.8A1.8 1.8 0 0 0 5 8.3v8.9A1.8 1.8 0 0 0 6.8 19h8.9a1.8 1.8 0 0 0 1.8-1.8V14" />
    </>
  ),
  check: <path d="m4.8 12.4 4.6 4.6L19.2 7.2" />,
  alert: (
    <>
      <path d="M12 4.2 21 19.5H3Z" />
      <path d="M12 9.6v4.6M12 16.8h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.2M12 7.8h.01" />
    </>
  ),
  shuffle: (
    <>
      <path d="M4 7h3.2c4.8 0 5.8 10 10.6 10H20" />
      <path d="M4 17h3.2c1.8 0 3-1.4 4-3.1M13.8 9.5c1-1.5 2.2-2.5 4-2.5H20" />
      <path d="m17.4 4.8 2.6 2.2-2.6 2.2M17.4 14.8l2.6 2.2-2.6 2.2" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  chevronRight: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  pin: (
    <>
      <path d="M9 4.5h6l-.8 5 2.8 2.7v1.6H7v-1.6l2.8-2.7Z" />
      <path d="M12 13.8v5.7" />
    </>
  ),
  mouse: (
    <>
      <rect x="6.8" y="3.5" width="10.4" height="17" rx="5.2" />
      <path d="M12 7v3.2" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.2V12l3.2 1.9" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3.4v2.2M12 18.4v2.2M3.4 12h2.2M18.4 12h2.2M5.9 5.9l1.6 1.6M16.5 16.5l1.6 1.6M18.1 5.9l-1.6 1.6M7.5 16.5l-1.6 1.6" />
    </>
  ),
  power: (
    <>
      <path d="M12 3.8v8" />
      <path d="M7.3 6.6a7.6 7.6 0 1 0 9.4 0" />
    </>
  ),
  rotate: (
    <>
      <path d="M4.8 12a7.2 7.2 0 0 1 12.4-5" />
      <path d="M17.5 3.8v3.7h-3.7" />
      <path d="M19.2 12a7.2 7.2 0 0 1-12.4 5" />
      <path d="M6.5 20.2v-3.7h3.7" />
    </>
  ),
  sparkles: (
    <>
      <path d="M11 3.5c.6 3.8 2.2 5.4 6 6-3.8.6-5.4 2.2-6 6-.6-3.8-2.2-5.4-6-6 3.8-.6 5.4-2.2 6-6Z" />
      <path d="M18.2 14.3c.3 2 1.1 2.8 3.1 3.1-2 .3-2.8 1.1-3.1 3.1-.3-2-1.1-2.8-3.1-3.1 2-.3 2.8-1.1 3.1-3.1Z" />
    </>
  ),
  layers: (
    <>
      <path d="m12 4 8.5 4.4L12 12.8 3.5 8.4Z" />
      <path d="m4.5 12.2 7.5 3.9 7.5-3.9M4.5 16l7.5 3.9 7.5-3.9" />
    </>
  ),
  keyboard: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2.2" />
      <path d="M6.6 9.6h.01M10.2 9.6h.01M13.8 9.6h.01M17.4 9.6h.01M7.2 14.4h9.6" />
    </>
  ),
  terminal: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.4" />
      <path d="m7.2 9.4 3 2.7-3 2.7M12.8 15h4" />
    </>
  )
};

export interface UiIconProps {
  name: UiIconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export function UiIcon({ name, size = 18, strokeWidth = 1.8, className = '' }: UiIconProps): React.JSX.Element {
  return (
    <svg
      className={`ui-icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  );
}
