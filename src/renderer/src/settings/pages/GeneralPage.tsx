import { useState } from 'react';
import { THEMES } from '@shared/constants';
import { formatBytes } from '@shared/logic';
import type { AppInfo, DockConfig } from '@shared/types';
import { BrandMark } from '../../components/BallMark';
import { UiIcon, type UiIconName } from '../../components/UiIcon';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Switch } from '../components/Switch';

export interface GeneralPageProps {
  config: DockConfig;
  info: AppInfo;
  mutate: (updater: (config: DockConfig) => DockConfig) => void;
  showToast: (text: string, tone?: 'ok' | 'error') => void;
}

interface SettingRowProps {
  icon: UiIconName;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}

function SettingRow({ icon, title, description, children }: SettingRowProps): React.JSX.Element {
  return (
    <div className="setting-row">
      <span className="setting-row__icon">
        <UiIcon name={icon} size={18} />
      </span>
      <div className="setting-row__text">
        <strong>{title}</strong>
        {description !== undefined && <p>{description}</p>}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

export function GeneralPage({ config, info, mutate, showToast }: GeneralPageProps): React.JSX.Element {
  const [resetOpen, setResetOpen] = useState(false);
  const [resettingPosition, setResettingPosition] = useState(false);
  const [resettingConfig, setResettingConfig] = useState(false);

  const setPreference = (patch: Partial<DockConfig['preferences']>): void => {
    mutate((draft) => ({
      ...draft,
      preferences: { ...draft.preferences, ...patch }
    }));
  };

  const handleResetPosition = async (): Promise<void> => {
    setResettingPosition(true);
    try {
      await window.dock.overlay.resetPosition();
      showToast('悬浮球已移回主屏幕右下角');
    } catch (error) {
      showToast(`重置位置失败：${(error as Error).message}`, 'error');
    } finally {
      setResettingPosition(false);
    }
  };

  const handleOpenConfigDir = async (): Promise<void> => {
    try {
      await window.dock.app.openConfigDir();
    } catch (error) {
      showToast(`无法打开目录：${(error as Error).message}`, 'error');
    }
  };

  const handleResetConfig = async (): Promise<void> => {
    setResetOpen(false);
    setResettingConfig(true);
    try {
      await window.dock.config.reset();
    } catch (error) {
      showToast(`恢复默认配置失败：${(error as Error).message}`, 'error');
    } finally {
      setResettingConfig(false);
    }
  };

  const currentTheme = THEMES[config.theme];

  return (
    <div className="page-scroll general-page">
      <div className="general-grid">
        <div className="general-col">
          <section className="card settings-card">
            <header className="settings-card__head">
              <div>
                <span className="overline">BEHAVIOR</span>
                <h2>启动与交互</h2>
              </div>
            </header>
            <SettingRow icon="power" title="开机自动启动">
              <Switch
                label="开机自动启动"
                checked={config.preferences.launchAtLogin}
                onChange={(next) => setPreference({ launchAtLogin: next })}
              />
            </SettingRow>
            <div className="row-divider" />
            <SettingRow icon="mouse" title="点击外部自动收起">
              <Switch
                label="点击外部自动收起"
                checked={config.preferences.autoCollapse}
                onChange={(next) => setPreference({ autoCollapse: next })}
              />
            </SettingRow>
          </section>

          <section className="card settings-card">
            <header className="settings-card__head">
              <div>
                <span className="overline">LOCATION & DATA</span>
                <h2>悬浮球与数据</h2>
              </div>
            </header>
            <SettingRow icon="pin" title="悬浮球位置">
              <button
                type="button"
                className="btn btn--soft"
                disabled={resettingPosition}
                onClick={() => void handleResetPosition()}
              >
                <UiIcon name="rotate" size={14} />
                重置位置
              </button>
            </SettingRow>
            <div className="row-divider" />
            <SettingRow
              icon="folder"
              title="配置与数据目录"
              description={
                <span className="path-text" title={info.configDir}>
                  {info.configDir}
                </span>
              }
            >
              <button type="button" className="btn btn--soft" onClick={() => void handleOpenConfigDir()}>
                <UiIcon name="external" size={14} />
                打开目录
              </button>
            </SettingRow>
          </section>

          <div className="card danger-row">
            <div className="danger-row__text">
              <span className="danger-row__icon">
                <UiIcon name="refresh" size={17} />
              </span>
              <div>
                <strong>恢复默认配置</strong>
              </div>
            </div>
            <button
              type="button"
              className="btn btn--ghost-danger"
              disabled={resettingConfig}
              onClick={() => setResetOpen(true)}
            >
              恢复默认
            </button>
          </div>
        </div>

        <div className="general-col">
          <section className="card about-card">
            <div className="about-brand">
              <BrandMark size={46} logo={config.logo} />
              <div className="about-brand__text">
                <h2>
                  浮坞 <span>FloatDock</span>
                </h2>
              </div>
              <span className="version-chip">v{info.version}</span>
            </div>
            <div className="about-foot">
              <span>
                <UiIcon name="layers" size={14} />
                {config.buttons.length} 个动作按钮
              </span>
              <span>
                <UiIcon name="palette" size={14} />
                {currentTheme.name}
              </span>
              <span>
                <UiIcon name="logs" size={14} />
                {config.dockSize} px · 默认日志上限 {formatBytes(info.logMaxBytes)}
              </span>
            </div>
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="恢复默认配置？"
        description="主题、Logo、形状、Dock 尺寸、按钮与偏好将恢复为初始状态，已生成的日志文件会保留。"
        confirmLabel="恢复默认配置"
        onCancel={() => setResetOpen(false)}
        onConfirm={() => void handleResetConfig()}
      />
    </div>
  );
}
