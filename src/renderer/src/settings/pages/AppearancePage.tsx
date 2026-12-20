import { useEffect, useState, type CSSProperties } from 'react';
import {
  BALL_SHAPES,
  DEFAULT_DOCK_SIZE,
  DOCK_SIZE_MAX,
  DOCK_SIZE_MIN,
  LOGO_LIST,
  THEMES,
  THEME_LIST
} from '@shared/constants';
import { dockMetrics, normalizeDockSize } from '@shared/logic';
import type { BallShape, DockConfig, LogoId, ThemeId } from '@shared/types';
import { LogoGlyph } from '../../components/LogoGlyph';
import { UiIcon } from '../../components/UiIcon';
import { ThemePreview } from '../components/ThemePreview';

export interface AppearancePageProps {
  config: DockConfig;
  mutate: (updater: (config: DockConfig) => DockConfig) => void;
}

const THEME_ACCENTS: Record<ThemeId, string> = {
  neu: '#3f66f2',
  swiss: '#e63324',
  brutal: '#ff5ca8'
};

export function AppearancePage({ config, mutate }: AppearancePageProps): React.JSX.Element {
  const current = THEMES[config.theme];
  const accent = THEME_ACCENTS[config.theme];
  const [sizeDraft, setSizeDraft] = useState(String(config.dockSize));

  useEffect(() => {
    setSizeDraft(String(config.dockSize));
  }, [config.dockSize]);

  const selectTheme = (theme: ThemeId): void => {
    if (theme === config.theme) return;
    mutate((draft) => ({ ...draft, theme }));
  };

  const selectLogo = (logo: LogoId): void => {
    if (logo === config.logo) return;
    mutate((draft) => ({ ...draft, logo }));
  };

  const selectShape = (ballShape: BallShape): void => {
    if (ballShape === config.ballShape) return;
    mutate((draft) => ({ ...draft, ballShape }));
  };

  const setDockSize = (value: number): void => {
    const next = normalizeDockSize(value);
    if (next === config.dockSize) return;
    mutate((draft) => ({ ...draft, dockSize: next }));
  };

  const metrics = dockMetrics(config.dockSize);

  return (
    <div className="page-scroll appearance-page">
      <section className="card appearance-controls" aria-label="悬浮球外观">
        <div className="appearance-block">
          <div className="appearance-block__head">
            <div>
              <span className="overline">BALL LOGO</span>
              <h2>悬浮球 Logo</h2>
            </div>
          </div>
          <div className="logo-options" role="radiogroup" aria-label="悬浮球 Logo">
            {LOGO_LIST.map((logo) => {
              const selected = logo.id === config.logo;
              return (
                <button
                  key={logo.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`logo-option ${selected ? 'is-selected' : ''}`}
                  onClick={() => selectLogo(logo.id)}
                >
                  <span
                    className={`logo-option__preview shape-${config.ballShape}`}
                    style={{ color: '#2b2e36', '--mark-accent': accent } as CSSProperties}
                  >
                    <LogoGlyph logo={logo.id} className="logo-option__glyph" />
                  </span>
                  <span className="logo-option__text">
                    <strong>{logo.name}</strong>
                  </span>
                  <span className="logo-option__check" aria-hidden="true">
                    {selected && <UiIcon name="check" size={11} strokeWidth={2.8} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="row-divider" />

        <div className="appearance-block">
          <div className="appearance-block__head">
            <div>
              <span className="overline">BALL SHAPE</span>
              <h2>悬浮球形状</h2>
            </div>
          </div>
          <div className="shape-options" role="radiogroup" aria-label="悬浮球形状">
            {BALL_SHAPES.map((shape) => {
              const selected = shape.id === config.ballShape;
              return (
                <button
                  key={shape.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`shape-option ${selected ? 'is-selected' : ''}`}
                  onClick={() => selectShape(shape.id)}
                >
                  <span
                    className={`shape-option__preview shape-${shape.id}`}
                    style={{ color: '#2b2e36', '--mark-accent': accent } as CSSProperties}
                  >
                    <LogoGlyph logo={config.logo} className="shape-option__glyph" />
                  </span>
                  <span className="shape-option__text">
                    <strong>{shape.name}</strong>
                  </span>
                  <span className="shape-option__radio" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="row-divider" />

        <div className="appearance-block">
          <div className="appearance-block__head">
            <div>
              <span className="overline">DOCK SIZE</span>
              <h2>Dock 尺寸</h2>
            </div>
            <span className="size-readout" id="dock-size-readout">
              悬浮球 {metrics.size} px · 展开面板 {metrics.expandedWidth} × {metrics.expandedHeight} px
            </span>
          </div>
          <div className="size-control" role="group" aria-label="Dock 尺寸">
            <button
              type="button"
              className="stepper-btn"
              aria-label="减小 1 像素"
              disabled={config.dockSize <= DOCK_SIZE_MIN}
              onClick={() => setDockSize(config.dockSize - 1)}
            >
              −
            </button>
            <input
              className="size-slider"
              type="range"
              min={DOCK_SIZE_MIN}
              max={DOCK_SIZE_MAX}
              step={1}
              value={config.dockSize}
              aria-label="Dock 尺寸滑块"
              onChange={(event) => setDockSize(Number(event.target.value))}
            />
            <button
              type="button"
              className="stepper-btn"
              aria-label="增大 1 像素"
              disabled={config.dockSize >= DOCK_SIZE_MAX}
              onClick={() => setDockSize(config.dockSize + 1)}
            >
              +
            </button>
            <div className="size-number">
              <input
                id="dock-size"
                type="number"
                min={DOCK_SIZE_MIN}
                max={DOCK_SIZE_MAX}
                step={1}
                value={sizeDraft}
                aria-label="Dock 尺寸（像素）"
                onChange={(event) => {
                  const raw = event.target.value;
                  setSizeDraft(raw);
                  const numeric = Number(raw);
                  if (
                    raw.trim() !== '' &&
                    Number.isFinite(numeric) &&
                    numeric >= DOCK_SIZE_MIN &&
                    numeric <= DOCK_SIZE_MAX
                  ) {
                    setDockSize(numeric);
                  }
                }}
                onBlur={(event) => {
                  const numeric = Number(event.target.value);
                  const next = normalizeDockSize(
                    event.target.value.trim() === '' || !Number.isFinite(numeric)
                      ? config.dockSize
                      : numeric
                  );
                  setSizeDraft(String(next));
                  setDockSize(next);
                }}
              />
              <span>px</span>
            </div>
            <button
              type="button"
              className="btn btn--soft btn--sm"
              onClick={() => setDockSize(DEFAULT_DOCK_SIZE)}
            >
              重置
            </button>
          </div>
        </div>
      </section>

      <div className="appearance-intro">
        <div>
          <span className="overline">STYLE LIBRARY</span>
          <h2>主题风格</h2>
        </div>
        <div className="current-theme">
          <span className="current-theme__label">当前生效</span>
          <span className="current-theme__name">
            {current.name}
            <small>{current.nameEn}</small>
          </span>
        </div>
      </div>

      <div className="theme-grid" role="radiogroup" aria-label="外观风格">
        {THEME_LIST.map((theme) => {
          const selected = theme.id === config.theme;
          return (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`theme-card ${selected ? 'is-selected' : ''}`}
              onClick={() => selectTheme(theme.id)}
            >
              <ThemePreview id={theme.id} logo={config.logo} ballShape={config.ballShape} />
              <div className="theme-card__body">
                <div className="theme-card__head">
                  <div className="theme-card__title">
                    <span className="theme-card__index">{theme.index}</span>
                    <h3>{theme.name}</h3>
                    <span className="theme-card__en">{theme.nameEn}</span>
                  </div>
                  <span className="theme-card__check" aria-hidden="true">
                    {selected && <UiIcon name="check" size={13} strokeWidth={2.6} />}
                  </span>
                </div>
                <div className="theme-card__foot">
                  <div className="swatches" aria-hidden="true">
                    {theme.swatches.map((color) => (
                      <span key={color} style={{ background: color }} />
                    ))}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
