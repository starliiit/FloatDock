import type { LogoId } from '@shared/types';
import { LogoGlyph } from './LogoGlyph';

export interface BallMarkProps {
  logo?: LogoId;
  open?: boolean;
  className?: string;
}

/**
 * FloatDock ball mark. The chosen LogoGlyph is shown while the dock is stored;
 * when expanded it rotates away and reveals a close cross.
 */
export function BallMark({ logo = 'orbit', open = false, className = '' }: BallMarkProps): React.JSX.Element {
  return (
    <span className={`ball-mark ${open ? 'is-open' : ''} ${className}`.trim()} aria-hidden="true">
      <LogoGlyph logo={logo} className="ball-mark__logo" />
      <span className="ball-mark__cross">
        <i />
        <i />
      </span>
    </span>
  );
}

export function BrandMark({ size = 30, logo = 'orbit' }: { size?: number; logo?: LogoId }): React.JSX.Element {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <LogoGlyph logo={logo} className="brand-mark__glyph" />
    </span>
  );
}
