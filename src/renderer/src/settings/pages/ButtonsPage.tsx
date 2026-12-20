import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILTIN_ICONS,
  DEFAULT_LOG_MAX_MB,
  LETTER_STYLE_COUNT,
  LOG_BACKUPS,
  LOG_MAX_MB,
  LOG_MIN_MB
} from '@shared/constants';
import {
  defaultGlyphStyle,
  formatBytes,
  isValidGlyphText,
  logLimitBytes,
  nextGlyphStyle,
  normalizeGlyphText,
  randomGlyphStyle,
  resolveLogTarget,
  suggestGlyphText,
  type ValidationResult
} from '@shared/logic';
import type {
  ActionButton,
  AppInfo,
  BuiltinIconName,
  DockConfig,
  LettersIconConfig,
  WindowMode
} from '@shared/types';
import { ActionGlyph } from '../../components/ActionGlyph';
import { LetterMark } from '../../components/LetterMark';
import { UiIcon } from '../../components/UiIcon';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Switch } from '../components/Switch';

export interface ButtonsPageProps {
  config: DockConfig;
  validation: ValidationResult;
  info: AppInfo;
  selectedId: string | null;
  running: Record<string, number>;
  onSelect: (id: string | null) => void;
  mutate: (updater: (config: DockConfig) => DockConfig) => void;
  showToast: (text: string, tone?: 'ok' | 'error') => void;
}

const WINDOW_MODE_OPTIONS: { id: WindowMode; label: string }[] = [
  { id: 'auto', label: '自动' },
  { id: 'visible', label: '显示窗口' },
  { id: 'hidden', label: '隐藏窗口' }
];

function createId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `btn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

function uniqueButtonName(base: string, existing: ActionButton[]): string {
  const names = new Set(existing.map((entry) => entry.name.trim().toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${base} ${index}`;
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${Date.now().toString(36)}`;
}

export function ButtonsPage({
  config,
  validation,
  info,
  selectedId,
  running,
  onSelect,
  mutate,
  showToast
}: ButtonsPageProps): React.JSX.Element {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [glyphInput, setGlyphInput] = useState('');
  const glyphComposingRef = useRef(false);

  const selected = useMemo(
    () => config.buttons.find((entry) => entry.id === selectedId) ?? null,
    [config.buttons, selectedId]
  );
  const lettersIcon: LettersIconConfig | null =
    selected && selected.icon.type === 'letters' ? selected.icon : null;
  const glyphValue = lettersIcon?.letters ?? '';

  // Keep the local input in sync when switching buttons or changing icon mode,
  // without interrupting an active Chinese IME composition.
  useEffect(() => {
    if (glyphComposingRef.current) return;
    setGlyphInput(glyphValue);
  }, [selected?.id, glyphValue]);

  const selectedIndex = selected ? config.buttons.findIndex((entry) => entry.id === selected.id) : -1;
  const atLimit = config.buttons.length >= info.maxButtons;

  const errors = selected ? validation.buttonErrors[selected.id] ?? [] : [];
  const nameError = errors.some((entry) => entry.includes('按钮名称'));
  const programError = errors.some((entry) => entry.includes('程序'));
  const cwdError = errors.some((entry) => entry.includes('工作目录'));
  const logDirError = errors.some((entry) => entry.includes('日志目录'));
  const logSizeError = errors.some((entry) => entry.includes('日志文件大小'));
  const lettersError = errors.some((entry) => entry.includes('文字图案'));

  const updateSelected = (patch: Partial<ActionButton>): void => {
    if (!selected) return;
    mutate((current) => ({
      ...current,
      buttons: current.buttons.map((entry) =>
        entry.id === selected.id ? { ...entry, ...patch } : entry
      )
    }));
  };

  const handleAdd = (): void => {
    if (atLimit) {
      showToast(`最多只能配置 ${info.maxButtons} 个按钮`, 'error');
      return;
    }
    const id = createId();
    const created: ActionButton = {
      id,
      name: uniqueButtonName('新按钮', config.buttons),
      icon: { type: 'builtin', name: 'rocket' },
      program: '',
      args: [],
      cwd: info.defaultCwd,
      logDir: '',
      windowMode: 'auto',
      logEnabled: true,
      logMaxMB: DEFAULT_LOG_MAX_MB
    };
    mutate((current) => ({ ...current, buttons: [...current.buttons, created] }));
    onSelect(id);
  };

  const handleDelete = (): void => {
    if (!selected) return;
    const index = selectedIndex;
    const remaining = config.buttons.filter((entry) => entry.id !== selected.id);
    const fallback = remaining[Math.min(index, remaining.length - 1)] ?? null;
    mutate((current) => ({
      ...current,
      buttons: current.buttons.filter((entry) => entry.id !== selected.id)
    }));
    onSelect(fallback?.id ?? null);
    setDeleteOpen(false);
    showToast(`已删除「${selected.name.trim() || '未命名按钮'}」`);
  };

  const handleMove = (direction: -1 | 1): void => {
    if (!selected) return;
    const target = selectedIndex + direction;
    if (target < 0 || target >= config.buttons.length) return;
    mutate((current) => {
      const next = [...current.buttons];
      const [moved] = next.splice(selectedIndex, 1);
      next.splice(target, 0, moved);
      return { ...current, buttons: next };
    });
  };

  const handleRun = async (): Promise<void> => {
    if (!selected) return;
    try {
      const result = await window.dock.runner.run(selected.id);
      if (!result.ok) showToast(result.error ?? '启动失败', 'error');
    } catch (error) {
      showToast(`启动失败：${(error as Error).message}`, 'error');
    }
  };

  const handlePickProgram = async (): Promise<void> => {
    const picked = await window.dock.dialog.pickProgram();
    if (picked) updateSelected({ program: picked });
  };

  const handlePickCwd = async (): Promise<void> => {
    if (!selected) return;
    const picked = await window.dock.dialog.pickDirectory(selected.cwd || info.defaultCwd);
    if (picked) updateSelected({ cwd: picked });
  };

  const handlePickLogDir = async (): Promise<void> => {
    if (!selected) return;
    const picked = await window.dock.dialog.pickDirectory(
      selected.logDir || selected.cwd || info.defaultCwd
    );
    if (picked) updateSelected({ logDir: picked });
  };

  const setArgs = (args: string[]): void => updateSelected({ args });

  const switchIconType = (type: 'builtin' | 'letters'): void => {
    if (!selected) return;
    if (type === 'builtin' && selected.icon.type !== 'builtin') {
      updateSelected({ icon: { type: 'builtin', name: 'rocket' } });
    } else if (type === 'letters' && selected.icon.type !== 'letters') {
      const letters = suggestGlyphText(selected.name);
      updateSelected({
        icon: { type: 'letters', letters, style: defaultGlyphStyle(letters) }
      });
    }
  };

  const commitGlyphText = (letters: string): void => {
    if (!selected) return;
    const previousStyle =
      selected.icon.type === 'letters' ? selected.icon.style : defaultGlyphStyle(letters);
    if (selected.icon.type === 'letters' && selected.icon.letters === letters) return;
    const style = isValidGlyphText(letters) ? defaultGlyphStyle(letters) : previousStyle;
    updateSelected({ icon: { type: 'letters', letters, style } });
  };

  const handleGlyphInput = (raw: string): void => {
    if (glyphComposingRef.current) {
      setGlyphInput(raw);
      return;
    }
    const normalized = normalizeGlyphText(raw);
    setGlyphInput(normalized);
    commitGlyphText(normalized);
  };

  const handleGlyphCompositionEnd = (raw: string): void => {
    glyphComposingRef.current = false;
    const normalized = normalizeGlyphText(raw);
    setGlyphInput(normalized);
    commitGlyphText(normalized);
  };

  const handleRerollLetters = (): void => {
    if (!selected || selected.icon.type !== 'letters') return;
    const nextStyle = nextGlyphStyle(selected.icon.style);
    const icon: LettersIconConfig = { ...selected.icon, style: nextStyle };
    updateSelected({ icon });
  };

  const handleRandomLetters = (): void => {
    if (!selected || selected.icon.type !== 'letters') return;
    const icon: LettersIconConfig = { ...selected.icon, style: randomGlyphStyle() };
    updateSelected({ icon });
  };

  const glyphStyle = lettersIcon ? lettersIcon.style : 0;
  const isBuiltinGlyphStyle = glyphStyle < LETTER_STYLE_COUNT;

  const logTarget = selected
    ? resolveLogTarget({ name: selected.name, cwd: selected.cwd, logDir: selected.logDir })
    : null;
  const logSeparator = logTarget?.path.includes('\\') ? '\\' : '/';
  const logPrefix = logTarget
    ? logTarget.directory
      ? `${logTarget.directory.replace(/[\\/]+$/, '')}${logSeparator}`
      : `未设置工作目录${logSeparator}`
    : '';

  return (
    <div className="buttons-layout">
      <aside className="card button-list" aria-label="动作按钮列表">
        <div className="button-list__head">
          <div>
            <span className="overline">ACTIONS</span>
            <h2>动作按钮</h2>
          </div>
          <button
            type="button"
            className="add-button"
            aria-label="新建按钮"
            title={atLimit ? `最多 ${info.maxButtons} 个按钮` : '新建按钮'}
            disabled={atLimit}
            onClick={handleAdd}
          >
            <UiIcon name="plus" size={18} strokeWidth={2.2} />
          </button>
        </div>

        <div className="button-list__items">
          {config.buttons.length === 0 && (
            <div className="button-list__empty">
              <div className="button-list__empty-icon">
                <UiIcon name="layers" size={22} />
              </div>
              <strong>还没有按钮</strong>
            </div>
          )}
          {config.buttons.map((button, index) => {
            const active = button.id === selectedId;
            const invalid = Boolean(validation.buttonErrors[button.id]?.length);
            const isRunning = (running[button.id] ?? 0) > 0;
            return (
              <button
                key={button.id}
                type="button"
                className={`action-item ${active ? 'is-active' : ''}`}
                onClick={() => onSelect(button.id)}
              >
                <span className="action-item__icon">
                  <ActionGlyph icon={button.icon} />
                </span>
                <span className="action-item__text">
                  <span className="action-item__name">
                    {button.name.trim() || '未命名按钮'}
                    {invalid && (
                      <span className="action-item__warn" title="配置尚未完善">
                        !
                      </span>
                    )}
                  </span>
                  <span className="action-item__meta">
                    {button.program.trim() || '尚未配置程序'}
                  </span>
                </span>
                <span className="action-item__side">
                  {isRunning ? (
                    <span className="action-item__running" title="运行中" />
                  ) : (
                    <span className="action-item__index">{String(index + 1).padStart(2, '0')}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <div className="button-list__foot">
          <span>
            已配置 <strong>{config.buttons.length}</strong> / {info.maxButtons}
          </span>
        </div>
      </aside>

      <section className="card editor" aria-label="按钮详情">
        {!selected ? (
          <div className="editor-empty">
            <div className="editor-empty__art">
              <span className="editor-empty__circle editor-empty__circle--a" />
              <span className="editor-empty__circle editor-empty__circle--b" />
              <span className="editor-empty__circle editor-empty__circle--c" />
            </div>
            <h2>{config.buttons.length === 0 ? '创建第一个动作按钮' : '选择一个按钮开始编辑'}</h2>
            {config.buttons.length === 0 && (
              <button type="button" className="btn btn--dark btn--lg" onClick={handleAdd}>
                <UiIcon name="plus" size={16} />
                新建按钮
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="editor__top">
              <div className="editor__preview" aria-hidden="true">
                <ActionGlyph icon={selected.icon} className="editor__glyph" />
              </div>
              <div className="editor__title">
                <label className="field-label" htmlFor="button-name">
                  显示名称
                </label>
                <input
                  id="button-name"
                  className={`title-input ${nameError ? 'has-error' : ''}`}
                  value={selected.name}
                  placeholder="例如：启动本地服务"
                  maxLength={40}
                  spellCheck={false}
                  onChange={(event) => updateSelected({ name: event.target.value })}
                />
                <div className="editor__sub">
                  <span>第 {selectedIndex + 1} 个按钮</span>
                  <span className="dot-sep" />
                  {(running[selected.id] ?? 0) > 0 ? (
                    <span className="running-badge">
                      <i />
                      运行中{(running[selected.id] ?? 0) > 1 ? ` ×${running[selected.id]}` : ''}
                    </span>
                  ) : (
                    <span>{selected.name.trim() ? `日志文件：${logTarget?.fileName}` : '等待命名'}</span>
                  )}
                </div>
              </div>
              <div className="editor__tools">
                <div className="tool-group">
                  <button
                    type="button"
                    className="icon-btn"
                    title="上移"
                    aria-label="上移按钮"
                    disabled={selectedIndex <= 0}
                    onClick={() => handleMove(-1)}
                  >
                    <UiIcon name="arrowUp" size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="下移"
                    aria-label="下移按钮"
                    disabled={selectedIndex >= config.buttons.length - 1}
                    onClick={() => handleMove(1)}
                  >
                    <UiIcon name="arrowDown" size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    title="删除按钮"
                    aria-label="删除按钮"
                    onClick={() => setDeleteOpen(true)}
                  >
                    <UiIcon name="trash" size={16} />
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn--dark"
                  disabled={errors.length > 0}
                  title={errors.length > 0 ? '请先完善上方提示的配置项' : '立即执行一次并记录日志'}
                  onClick={() => void handleRun()}
                >
                  <UiIcon name="play" size={13} />
                  {(running[selected.id] ?? 0) > 0 ? '再次运行' : '运行一次'}
                </button>
              </div>
            </div>

            {errors.length > 0 && (
              <div className="editor__errors" role="alert">
                <span className="editor__errors-icon">
                  <UiIcon name="alert" size={16} />
                </span>
                <div>
                  <strong>还有 {errors.length} 项需要完善，完善后才会同步到悬浮球</strong>
                  <ul>
                    {errors.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <div className="editor__scroll">
              <section className="form-section">
                <div className="section-head">
                  <span className="section-num">01</span>
                  <div>
                    <h2>执行</h2>
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="button-program">程序或命令</label>
                    <div className={`input-group ${programError ? 'has-error' : ''}`}>
                      <UiIcon name="app" size={17} />
                      <input
                        id="button-program"
                        value={selected.program}
                        placeholder="例如 chrome.exe、node 或完整路径"
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(event) => updateSelected({ program: event.target.value })}
                      />
                      <button type="button" className="btn btn--soft btn--sm" onClick={() => void handlePickProgram()}>
                        浏览…
                      </button>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="button-cwd">工作目录</label>
                    <div className={`input-group ${cwdError ? 'has-error' : ''}`}>
                      <UiIcon name="folder" size={17} />
                      <input
                        id="button-cwd"
                        value={selected.cwd}
                        placeholder="例如 C:\Projects\my-app"
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(event) => updateSelected({ cwd: event.target.value })}
                      />
                      <button type="button" className="btn btn--soft btn--sm" onClick={() => void handlePickCwd()}>
                        选择…
                      </button>
                    </div>
                  </div>

                  <div className="field field--full">
                    <div className="field__between">
                      <label>窗口显示</label>
                    </div>
                    <div className="window-mode" role="radiogroup" aria-label="窗口显示方式">
                      {WINDOW_MODE_OPTIONS.map((option) => {
                        const active = selected.windowMode === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`window-mode__option ${active ? 'is-active' : ''}`}
                            onClick={() => updateSelected({ windowMode: option.id })}
                          >
                            <span className="window-mode__radio" aria-hidden="true" />
                            <span className="window-mode__text">
                              <strong>{option.label}</strong>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="field field--full">
                    <div className="field__between">
                      <label>启动参数</label>
                      <span className="optional">可选</span>
                    </div>
                    <div className="args-editor">
                      {selected.args.map((arg, index) => (
                        <div className="arg-row" key={index}>
                          <span className="arg-row__num">{String(index + 1).padStart(2, '0')}</span>
                          <input
                            aria-label={`参数 ${index + 1}`}
                            value={arg}
                            placeholder="一个完整参数，内部可以包含空格"
                            spellCheck={false}
                            autoComplete="off"
                            onChange={(event) => {
                              const next = [...selected.args];
                              next[index] = event.target.value;
                              setArgs(next);
                            }}
                          />
                          <button
                            type="button"
                            className="icon-btn icon-btn--sm"
                            aria-label={`删除参数 ${index + 1}`}
                            title="删除参数"
                            onClick={() => setArgs(selected.args.filter((_, position) => position !== index))}
                          >
                            <UiIcon name="close" size={13} />
                          </button>
                        </div>
                      ))}
                      <div className="args-editor__foot">
                        <button
                          type="button"
                          className="arg-add"
                          onClick={() => setArgs([...selected.args, ''])}
                        >
                          <UiIcon name="plus" size={14} />
                          添加参数
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="field field--full">
                    <div className="log-config">
                      <div className="log-config__main">
                        <span className="log-config__icon">
                          <UiIcon name="logs" size={17} />
                        </span>
                        <div className="log-config__text">
                          <strong>执行日志</strong>
                        </div>
                        <Switch
                          checked={selected.logEnabled}
                          onChange={(next) => updateSelected({ logEnabled: next })}
                          label="执行日志"
                        />
                      </div>
                      {selected.logEnabled && (
                        <div className="log-config__size">
                          <label htmlFor="button-logmax">单文件大小上限</label>
                          <div className={`log-size-input ${logSizeError ? 'has-error' : ''}`}>
                            <input
                              id="button-logmax"
                              type="number"
                              min={LOG_MIN_MB}
                              max={LOG_MAX_MB}
                              step={1}
                              value={selected.logMaxMB}
                              onChange={(event) =>
                                updateSelected({
                                  logMaxMB: event.target.value === '' ? 0 : Number(event.target.value)
                                })
                              }
                            />
                            <span>MB</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className={`field field--full ${!selected.logEnabled ? 'is-disabled' : ''}`}>
                    <div className="field__between">
                      <label htmlFor="button-logdir">
                        日志目录 <span className="optional">可选</span>
                      </label>
                      {selected.logEnabled && selected.logDir.trim() && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => updateSelected({ logDir: '' })}
                        >
                          恢复为工作目录
                        </button>
                      )}
                    </div>
                    <div
                      className={`input-group ${logDirError && selected.logEnabled ? 'has-error' : ''} ${
                        !selected.logEnabled ? 'is-disabled' : ''
                      }`}
                    >
                      <UiIcon name="fileText" size={17} />
                      <input
                        id="button-logdir"
                        value={selected.logDir}
                        disabled={!selected.logEnabled}
                        placeholder={selected.logEnabled ? '留空则输出到工作目录' : '日志已关闭'}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(event) => updateSelected({ logDir: event.target.value })}
                      />
                      <button
                        type="button"
                        className="btn btn--soft btn--sm"
                        disabled={!selected.logEnabled}
                        onClick={() => void handlePickLogDir()}
                      >
                        选择…
                      </button>
                    </div>
                  </div>
                </div>

                {selected.logEnabled ? (
                  <div className="log-note">
                    <div className="log-note__icon">
                      <UiIcon name="logs" size={18} />
                    </div>
                    <div className="log-note__body">
                      <div className="log-note__title">滚动日志</div>
                      <div className="log-note__path" title={logTarget?.path}>
                        <span>{logPrefix}</span>
                        <strong>{logTarget?.fileName ?? '—'}</strong>
                      </div>
                      <div className="log-note__chips">
                        <span>stdout + stderr</span>
                        <span>单文件上限 {formatBytes(logLimitBytes(selected.logMaxMB))}</span>
                        <span>超出自动轮转</span>
                        <span>保留 {LOG_BACKUPS} 份历史</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="log-note log-note--off">
                    <div className="log-note__icon">
                      <UiIcon name="logs" size={18} />
                    </div>
                    <div className="log-note__body">
                      <div className="log-note__title">日志已关闭</div>
                    </div>
                  </div>
                )}
              </section>

              <section className="form-section">
                <div className="section-head">
                  <span className="section-num">02</span>
                  <div>
                    <h2>按钮图案</h2>
                  </div>
                </div>

                <div className="icon-editor">
                  <div className="icon-tabs" role="tablist" aria-label="图案类型">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selected.icon.type === 'builtin'}
                      className={selected.icon.type === 'builtin' ? 'is-active' : ''}
                      onClick={() => switchIconType('builtin')}
                    >
                      内置图案
                      <span className="tab-count">{BUILTIN_ICONS.length}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selected.icon.type === 'letters'}
                      className={selected.icon.type === 'letters' ? 'is-active' : ''}
                      onClick={() => switchIconType('letters')}
                    >
                      文字生成
                      <span className="tab-badge">A–Z / 中文</span>
                    </button>
                  </div>

                  {selected.icon.type === 'builtin' ? (
                    <div className="icon-grid" role="group" aria-label="内置图案">
                      {BUILTIN_ICONS.map((icon) => {
                        const active = selected.icon.type === 'builtin' && selected.icon.name === icon.name;
                        return (
                          <button
                            key={icon.name}
                            type="button"
                            className={`icon-option ${active ? 'is-active' : ''}`}
                            aria-pressed={active}
                            title={icon.label}
                            onClick={() =>
                              updateSelected({
                                icon: { type: 'builtin', name: icon.name as BuiltinIconName }
                              })
                            }
                          >
                            <span className="icon-option__glyph">
                              <ActionGlyph icon={{ type: 'builtin', name: icon.name }} />
                            </span>
                            <span className="icon-option__label">{icon.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : lettersIcon ? (
                    <div className="letters-panel">
                      <div className={`letters-panel__preview ${lettersError ? 'has-error' : ''}`}>
                        <LetterMark letters={lettersIcon.letters} style={lettersIcon.style} />
                      </div>
                      <div className="letters-panel__form">
                        <label htmlFor="button-letters">输入 1–4 个英文字母或 1–2 个中文字</label>
                        <div className="letters-input-row">
                          <input
                            id="button-letters"
                            className={`letters-input ${lettersError ? 'has-error' : ''}`}
                            value={glyphInput}
                            maxLength={8}
                            placeholder="AB 或 浮坞"
                            autoComplete="off"
                            spellCheck={false}
                            onCompositionStart={() => {
                              glyphComposingRef.current = true;
                            }}
                            onCompositionEnd={(event) =>
                              handleGlyphCompositionEnd(event.currentTarget.value)
                            }
                            onChange={(event) => handleGlyphInput(event.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn--soft"
                            onClick={handleRerollLetters}
                            title="切换下一种构图"
                          >
                            <UiIcon name="shuffle" size={15} />
                            换一种构图
                          </button>
                          <button
                            type="button"
                            className="btn btn--soft"
                            onClick={handleRandomLetters}
                            title="随机生成一种构图"
                          >
                            <UiIcon name="sparkles" size={15} />
                            随机
                          </button>
                        </div>
                        {lettersError ? (
                          <p className="field-error">
                            请输入 1–4 个英文字母（A–Z），或 1–2 个中文字，例如 AB、VSCO、浮 或 浮坞。
                          </p>
                        ) : null}
                        <div className="letters-panel__style">
                          <span>当前构图</span>
                          {isBuiltinGlyphStyle ? (
                            <div className="style-dots" aria-hidden="true">
                              {Array.from({ length: LETTER_STYLE_COUNT }, (_, index) => (
                                <i
                                  key={index}
                                  className={index === glyphStyle ? 'is-active' : ''}
                                />
                              ))}
                            </div>
                          ) : (
                            <span className="style-badge" aria-hidden="true">
                              ∞ 随机组合
                            </span>
                          )}
                          <span className="style-count">
                            {isBuiltinGlyphStyle
                              ? `内置 ${String(glyphStyle + 1).padStart(2, '0')} / 0${LETTER_STYLE_COUNT}`
                              : `随机构图 #${String(glyphStyle).padStart(4, '0')}`}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              </section>

            </div>

            <ConfirmDialog
              open={deleteOpen}
              title={`删除「${selected.name.trim() || '未命名按钮'}」？`}
              description="按钮会从悬浮球中移除，但历史日志文件仍会保留在工作目录中。此操作无法撤销。"
              confirmLabel="删除按钮"
              onCancel={() => setDeleteOpen(false)}
              onConfirm={handleDelete}
            />
          </>
        )}
      </section>
    </div>
  );
}
