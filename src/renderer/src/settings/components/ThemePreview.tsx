import { defaultGlyphStyle } from '@shared/logic';
import type { BallShape, IconConfig, LogoId, ThemeId } from '@shared/types';
import { ActionGlyph } from '../../components/ActionGlyph';
import { LogoGlyph } from '../../components/LogoGlyph';

const MINI_TILES: { label: string; icon: IconConfig }[] = [
  { label: '终端', icon: { type: 'builtin', name: 'terminal' } },
  { label: '文件', icon: { type: 'builtin', name: 'folder' } },
  { label: '文字', icon: { type: 'letters', letters: '文', style: defaultGlyphStyle('文') } }
];

export interface ThemePreviewProps {
  id: ThemeId;
  logo?: LogoId;
  ballShape?: BallShape;
}

/** Miniature dock rendered in pure CSS so each theme card shows the real look. */
export function ThemePreview({ id, logo = 'orbit', ballShape = 'circle' }: ThemePreviewProps): React.JSX.Element {
  return (
    <div className={`tp tp--${id}`} aria-hidden="true">
      {id === 'swiss' && (
        <>
          <span className="tp__bg tp__bg--a" />
          <span className="tp__bg tp__bg--b" />
          <span className="tp__bg tp__bg--c" />
        </>
      )}
      <div className="tp__dock">
        <div className={`tp__ball shape-${ballShape}`}>
          <LogoGlyph logo={logo} className="tp__logo" />
        </div>
        <div className="tp__tiles">
          {MINI_TILES.map((tile, index) => (
            <div className="tp__tile" key={tile.label}>
              <em>{`0${index + 1}`}</em>
              <span className="tp__glyph">
                <ActionGlyph icon={tile.icon} />
              </span>
              <span className="tp__label">{tile.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
