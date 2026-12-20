import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_NAME,
  APP_NAME_EN
} from '@shared/constants';
import {
  isScriptTask,
  toSettingsPayload,
  validateConfig
} from '@shared/logic';
import type {
  AppInfo,
  DockConfig
} from '@shared/types';
import { BrandMark } from '../components/BallMark';
import { UiIcon, type UiIconName } from '../components/UiIcon';
import { AppearancePage } from './pages/AppearancePage';
import { ButtonsPage } from './pages/ButtonsPage';
import { GeneralPage } from './pages/GeneralPage';
import { HelpPage } from './pages/HelpPage';
import { LogsPage } from './pages/LogsPage';

type PageId = 'buttons' | 'appearance' | 'logs' | 'general' | 'help';
type SaveState = 'saved' | 'saving' | 'invalid' | 'error';

interface PageMeta {
  eyebrow: string;
  index: string;
  title: string;
}

const PAGE_ORDER: PageId[] = ['buttons', 'appearance', 'logs', 'general', 'help'];

const PAGE_META: Record<PageId, PageMeta> = {
  buttons: { eyebrow: 'BUTTONS', index: '01', title: '按钮配置' },
  appearance: { eyebrow: 'APPEARANCE', index: '02', title: '外观风格' },
  logs: { eyebrow: 'RUN LOGS', index: '03', title: '运行日志' },
  general: { eyebrow: 'PREFERENCES', index: '04', title: '通用设置' },
  help: { eyebrow: 'HELP', index: '05', title: '帮助' }
};

const NAV_ITEMS: { id: PageId; icon: UiIconName; label: string; en: string }[] = [
  { id: 'buttons', icon: 'grid', label: '按钮配置', en: 'Buttons' },
  { id: 'appearance', icon: 'palette', label: '外观风格', en: 'Appearance' },
  { id: 'logs', icon: 'logs', label: '运行日志', en: 'Run Logs' },
  { id: 'general', icon: 'sliders', label: '通用设置', en: 'General' },
  { id: 'help', icon: 'info', label: '帮助', en: 'Help' }
];

function pageFromHash(): PageId {
  const hash = window.location.hash.replace(/^#\/?/, '');
  return (PAGE_ORDER as string[]).includes(hash) ? (hash as PageId) : 'buttons';
}

interface ToastState {
  key: number;
  text: string;
  tone: 'ok' | 'error';
}

export function SettingsApp(): React.JSX.Element {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [config, setConfig] = useState<DockConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>(() => pageFromHash());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [running, setRunning] = useState<Record<string, number>>({});
  const [toast, setToast] = useState<ToastState | null>(null);

  const configRef = useRef<DockConfig | null>(null);
  const skipSaveRef = useRef(true);
  const saveTimerRef = useRef<number | null>(null);
  const saveSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (text: string, tone: 'ok' | 'error' = 'ok', durationMs?: number) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ key: Date.now() + Math.random(), text, tone });
      toastTimerRef.current = window.setTimeout(
        () => setToast(null),
        durationMs ?? (tone === 'error' ? 3600 : 2300)
      );
    },
    []
  );

  /* ------------------------------ bootstrap ----------------------------- */
  useEffect(() => {
    let cancelled = false;
    Promise.all([window.dock.config.get(), window.dock.app.info()])
      .then(([loadedConfig, loadedInfo]) => {
        if (cancelled) return;
        skipSaveRef.current = true;
        configRef.current = loadedConfig;
        setConfig(loadedConfig);
        setInfo(loadedInfo);
        setSelectedId(loadedConfig.buttons[0]?.id ?? null);
        setSaveState('saved');
      })
      .catch((error: Error) => {
        if (!cancelled) setLoadError(error.message || '无法读取配置');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* --------------------------- external events -------------------------- */
  useEffect(() => {
    const offConfig = window.dock.config.onChanged((event) => {
      if (event.source === 'settings') return;
      if (event.source === 'ball') {
        // Ball drags/resets are owned by the main process, never echo them back.
        skipSaveRef.current = true;
        setConfig((previous) =>
          previous ? { ...previous, ball: { ...event.config.ball } } : previous
        );
        return;
      }
      // Full reset from the General page.
      saveSeqRef.current += 1;
      skipSaveRef.current = true;
      configRef.current = event.config;
      setConfig(event.config);
      setSelectedId(event.config.buttons[0]?.id ?? null);
      setSaveState('saved');
      showToast('已恢复默认配置');
    });

    const offRunEvent = window.dock.runner.onEvent((event) => {
      if (event.type === 'started') {
        const name = configRef.current?.buttons.find((entry) => entry.id === event.buttonId)?.name;
        showToast(name ? `已启动「${name.trim() || '未命名按钮'}」` : '程序已启动');
      } else if (event.type === 'exited') {
        const button = configRef.current?.buttons.find((entry) => entry.id === event.buttonId);
        if (button && isScriptTask(button)) {
          const label = button.name.trim() || '未命名按钮';
          if (event.code === 0) {
            showToast(`「${label}」已完成`, 'ok', 3600);
          } else {
            showToast(`「${label}」执行失败（退出码 ${event.code ?? '未知'}）`, 'error', 4200);
          }
        }
      } else if (event.type === 'error') {
        showToast(event.message ?? '启动失败', 'error');
      }
    });

    const offRunState = window.dock.runner.onState((event) => {
      setRunning((previous) => {
        const next = { ...previous };
        if (event.running > 0) next[event.buttonId] = event.running;
        else delete next[event.buttonId];
        return next;
      });
    });

    return () => {
      offConfig();
      offRunEvent();
      offRunState();
    };
  }, [showToast]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  /* ------------------------------ validation ---------------------------- */
  const validation = useMemo(
    () => validateConfig({ buttons: config?.buttons ?? [] }),
    [config?.buttons]
  );

  /* ------------------------------ auto save ----------------------------- */
  const mutate = useCallback((updater: (draft: DockConfig) => DockConfig) => {
    setConfig((previous) => {
      if (!previous) return previous;
      const next = updater(previous);
      configRef.current = next;
      return next;
    });
    skipSaveRef.current = false;
  }, []);

  useEffect(() => {
    if (!config) return undefined;
    if (skipSaveRef.current) {
      skipSaveRef.current = false;
      return undefined;
    }

    if (!validation.valid) {
      saveSeqRef.current += 1;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setSaveState('invalid');
      return undefined;
    }

    setSaveState('saving');
    const seq = ++saveSeqRef.current;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      const draft = configRef.current;
      if (!draft) return;
      try {
        await window.dock.config.save(toSettingsPayload(draft));
        if (seq === saveSeqRef.current) setSaveState('saved');
      } catch {
        if (seq === saveSeqRef.current) setSaveState('error');
      }
    }, 340);

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [config, validation.valid]);

  /* Flush a pending debounce when the window closes, so the last keystrokes
     are not lost if someone closes settings immediately after editing. */
  useEffect(() => {
    const onBeforeUnload = (): void => {
      if (!saveTimerRef.current) return;
      const draft = configRef.current;
      if (!draft || !validateConfig({ buttons: draft.buttons }).valid) return;
      try {
        if (window.dock.config.saveSync(toSettingsPayload(draft))) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
      } catch {
        // keep the pending timer; the regular auto-save can still retry
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  /* ------------------------------- selection ---------------------------- */
  useEffect(() => {
    if (!config) return;
    if (selectedId && config.buttons.some((entry) => entry.id === selectedId)) return;
    setSelectedId(config.buttons[0]?.id ?? null);
  }, [config, selectedId]);

  const navigate = (next: PageId): void => {
    setPage(next);
    try {
      window.history.replaceState(null, '', `#${next}`);
    } catch {
      // hash updates are a convenience only
    }
  };

  const selectedForLogs =
    selectedId && config?.buttons.some((entry) => entry.id === selectedId)
      ? selectedId
      : config?.buttons[0]?.id ?? null;

  /* -------------------------------- render ------------------------------ */
  if (loadError) {
    return (
      <div className="settings-blank">
        <div className="settings-blank__card">
          <span className="settings-blank__icon">
            <UiIcon name="alert" size={24} />
          </span>
          <h1>无法打开设置</h1>
          <p>{loadError}</p>
          <button type="button" className="btn btn--dark" onClick={() => window.location.reload()}>
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!info || !config) {
    return (
      <div className="settings-blank">
        <div className="settings-blank__loading">
          <span className="console-spinner" aria-hidden="true" />
          <span>正在准备浮坞设置…</span>
        </div>
      </div>
    );
  }

  const meta = PAGE_META[page];
  const saveLabel =
    saveState === 'saved'
      ? '已自动保存'
      : saveState === 'saving'
        ? '保存中…'
        : saveState === 'invalid'
          ? `还有 ${validation.errorCount} 项待完善`
          : '保存失败，请重试';
  const saveIcon: UiIconName =
    saveState === 'saved' ? 'check' : saveState === 'saving' ? 'refresh' : 'alert';

  return (
    <div className="settings-root" data-platform={info.platform}>
      <aside className="sidebar">
        <div className="sidebar__brand">
          <BrandMark size={36} logo={config.logo} />
          <div className="sidebar__brand-text">
            <div className="sidebar__brand-name">
              {APP_NAME} <span>{APP_NAME_EN}</span>
            </div>
          </div>
        </div>

        <nav className="sidebar__nav" aria-label="设置导航">
          <div className="nav-caption">工作台</div>
          {NAV_ITEMS.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(item.id)}
              >
                <span className="nav-item__icon">
                  <UiIcon name={item.icon} size={18} />
                </span>
                <span className="nav-item__label">
                  {item.label}
                  <small>{item.en}</small>
                </span>
                <UiIcon name="chevronRight" size={13} className="nav-item__chevron" />
              </button>
            );
          })}
        </nav>

        <div className="sidebar__spacer" />

        <div className="sidebar__meta">
          <span>v{info.version}</span>
          <span className="dot-sep dot-sep--dim" />
          <span>本地运行</span>
        </div>
      </aside>

      <main className="main">
        <div className="titlebar-drag" aria-hidden="true" />
        <header className="page-head">
          <div className="page-head__text">
            <div className="eyebrow">
              <span>{meta.eyebrow}</span>
              <i className="eyebrow__rule" />
              <span className="eyebrow__num">
                {meta.index} / {String(PAGE_ORDER.length).padStart(2, '0')}
              </span>
            </div>
            <h1>{meta.title}</h1>
          </div>
          <div className="page-head__side">
            {page !== 'help' && (
              <div className={`save-pill save-pill--${saveState}`} role="status" aria-live="polite">
                <UiIcon name={saveIcon} size={13} strokeWidth={2.2} />
                <span>{saveLabel}</span>
              </div>
            )}
          </div>
        </header>

        <div className="page-body">
          {page === 'buttons' && (
            <ButtonsPage
              config={config}
              validation={validation}
              info={info}
              selectedId={selectedId}
              running={running}
              onSelect={setSelectedId}
              mutate={mutate}
              showToast={showToast}
            />
          )}
          {page === 'appearance' && <AppearancePage config={config} mutate={mutate} />}
          {page === 'logs' && (
            <LogsPage
              config={config}
              info={info}
              initialButtonId={selectedForLogs}
              running={running}
              showToast={showToast}
            />
          )}
          {page === 'general' && (
            <GeneralPage config={config} info={info} mutate={mutate} showToast={showToast} />
          )}
          {page === 'help' && <HelpPage info={info} />}
        </div>
      </main>

      {toast && (
        <div key={toast.key} className={`settings-toast settings-toast--${toast.tone}`} role="status">
          <UiIcon name={toast.tone === 'error' ? 'alert' : 'check'} size={14} />
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
