import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LOG_VIEW_BYTES } from '@shared/constants';
import { formatBytes, logLimitBytes, resolveLogTarget } from '@shared/logic';
import type { AppInfo, DockConfig, LogReadResult } from '@shared/types';
import { ActionGlyph } from '../../components/ActionGlyph';
import { UiIcon } from '../../components/UiIcon';
import { ConfirmDialog } from '../components/ConfirmDialog';

export interface LogsPageProps {
  config: DockConfig;
  info: AppInfo;
  initialButtonId: string | null;
  running: Record<string, number>;
  showToast: (text: string, tone?: 'ok' | 'error') => void;
}

const MAX_VIEW_CHARS = 420_000;
const BYTE_ENCODER = new TextEncoder();

export function LogsPage({
  config,
  info,
  initialButtonId,
  running,
  showToast
}: LogsPageProps): React.JSX.Element {
  const [selectedId, setSelectedId] = useState<string | null>(
    initialButtonId ?? config.buttons[0]?.id ?? null
  );
  const [log, setLog] = useState<LogReadResult | null>(null);
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [clearOpen, setClearOpen] = useState(false);

  const logRef = useRef<LogReadResult | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const loadSeqRef = useRef(0);

  const selected = useMemo(
    () => config.buttons.find((entry) => entry.id === selectedId) ?? null,
    [config.buttons, selectedId]
  );

  useEffect(() => {
    if (selectedId && config.buttons.some((entry) => entry.id === selectedId)) return;
    setSelectedId(config.buttons[0]?.id ?? null);
  }, [config.buttons, selectedId]);

  const logKey = selected
    ? `${selected.id}|${selected.name}|${selected.cwd}|${selected.logDir}`
    : '';

  const loadLog = useCallback(
    async (spinner = true): Promise<void> => {
      const seq = ++loadSeqRef.current;
      if (!selectedId) {
        logRef.current = null;
        setLog(null);
        setContent('');
        setError(null);
        return;
      }
      if (spinner) setLoading(true);
      setError(null);
      try {
        const result = await window.dock.logs.read(selectedId);
        if (seq !== loadSeqRef.current) return;
        logRef.current = result;
        setLog(result);
        setContent(result?.content ?? '');
      } catch (readError) {
        if (seq !== loadSeqRef.current) return;
        logRef.current = null;
        setLog(null);
        setContent('');
        setError((readError as Error).message || '读取日志失败');
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }
    },
    [selectedId]
  );

  useEffect(() => {
    void loadLog(true);
  }, [loadLog, logKey]);

  /* Live tail: new log chunks and a reload once a process finishes. */
  useEffect(() => {
    const offAppend = window.dock.logs.onAppend((event) => {
      if (event.buttonId !== selectedId) return;
      const current = logRef.current;
      if (!current || event.path !== current.path) return;
      // The file is created lazily by the first write of a run. Track a cheap
      // optimistic size here; the exact files are re-read when the run exits.
      const delta = BYTE_ENCODER.encode(event.text).length;
      const updated: LogReadResult = {
        ...current,
        exists: true,
        activeSize: Math.min(current.maxBytes, current.activeSize + delta),
        totalSize: current.totalSize + delta
      };
      logRef.current = updated;
      setLog(updated);
      setContent((previous) => {
        const next = previous + event.text;
        return next.length > MAX_VIEW_CHARS ? next.slice(next.length - MAX_VIEW_CHARS) : next;
      });
    });
    const offRun = window.dock.runner.onEvent((event) => {
      if (event.type === 'exited' && event.buttonId === selectedId) {
        window.setTimeout(() => void loadLog(false), 140);
      }
    });
    return () => {
      offAppend();
      offRun();
    };
  }, [loadLog, selectedId]);

  useEffect(() => {
    if (!follow) return;
    const pre = preRef.current;
    if (pre) pre.scrollTop = pre.scrollHeight;
  }, [content, follow, log?.path, loading]);

  const handleRun = async (): Promise<void> => {
    if (!selected) return;
    try {
      const result = await window.dock.runner.run(selected.id);
      if (!result.ok) showToast(result.error ?? '启动失败', 'error');
    } catch (runError) {
      showToast(`启动失败：${(runError as Error).message}`, 'error');
    }
  };

  const handleOpenFolder = async (): Promise<void> => {
    if (!selected) return;
    try {
      await window.dock.logs.openFolder(selected.id);
    } catch (openError) {
      showToast(`无法打开日志目录：${(openError as Error).message}`, 'error');
    }
  };

  const handleClear = async (): Promise<void> => {
    if (!selected) return;
    setClearOpen(false);
    try {
      const result = await window.dock.logs.clear(selected.id);
      await loadLog(false);
      showToast(result.removed > 0 ? `已清空 ${result.removed} 个日志文件` : '日志已经是空的');
    } catch (clearError) {
      showToast(`清空失败：${(clearError as Error).message}`, 'error');
    }
  };

  const loggingEnabled = selected ? selected.logEnabled !== false : true;
  const maxBytes = log?.maxBytes ?? (selected ? logLimitBytes(selected.logMaxMB) : info.logMaxBytes);
  const activePercent = log ? Math.min(100, (log.activeSize / Math.max(1, log.maxBytes)) * 100) : 0;
  const archiveCount = log ? log.files.filter((file) => file.path !== log.path).length : 0;
  const historyLimit = log?.backups ?? info.logBackups;
  const selectedRunning = selected ? (running[selected.id] ?? 0) > 0 : false;
  const viewKb = Math.round(LOG_VIEW_BYTES / 1024);

  return (
    <div className="logs-layout">
      <aside className="card log-list" aria-label="日志文件列表">
        <div className="log-list__head">
          <div>
            <span className="overline">LOG FILES</span>
            <h2>日志文件</h2>
          </div>
          <span className="count-pill">{config.buttons.length}</span>
        </div>
        <div className="log-list__items">
          {config.buttons.length === 0 && (
            <div className="log-list__empty">
              <UiIcon name="logs" size={22} />
              <strong>还没有按钮</strong>
            </div>
          )}
          {config.buttons.map((button) => {
            const active = button.id === selectedId;
            const target = resolveLogTarget(button);
            const isRunning = (running[button.id] ?? 0) > 0;
            let sizeLabel: string;
            if (button.logEnabled === false) {
              sizeLabel = active && log?.exists ? `日志已关闭 · 旧日志 ${formatBytes(log.totalSize)}` : '日志已关闭';
            } else if (active && log) {
              sizeLabel = log.exists
                ? `${formatBytes(log.totalSize)}${archiveCount > 0 ? ` · ${log.files.length} 个文件` : ''}`
                : '尚无日志';
            } else {
              sizeLabel = target.fileName;
            }
            return (
              <button
                key={button.id}
                type="button"
                className={`log-item ${active ? 'is-active' : ''}`}
                onClick={() => setSelectedId(button.id)}
              >
                <span className="log-item__icon">
                  <ActionGlyph icon={button.icon} />
                </span>
                <span className="log-item__text">
                  <span className="log-item__name">
                    {button.name.trim() || '未命名按钮'}
                    {isRunning && (
                      <span className="log-item__running">
                        <i />
                        运行中
                      </span>
                    )}
                  </span>
                  <span className="log-item__meta">{sizeLabel}</span>
                </span>
                <UiIcon name="chevronRight" size={14} className="log-item__arrow" />
              </button>
            );
          })}
        </div>
      </aside>

      <section className="card console-card" aria-label="日志内容">
        <div className="console__head">
          <div className="console__file">
            <span className="console__file-icon">
              <UiIcon name="terminal" size={17} />
            </span>
            <div className="console__file-text">
              <div className="console__name">
                {log?.fileName ?? (selected ? `${selected.name}.log` : '运行日志')}
                {selectedRunning && (
                  <span className="console__live">
                    <i />
                    实时
                  </span>
                )}
              </div>
              <div className="console__path" title={log?.path}>
                {log?.path ?? (selected ? resolveLogTarget(selected).path : '选择左侧按钮查看日志')}
              </div>
            </div>
          </div>
          <div className="console__actions">
            <button
              type="button"
              className={`chip-btn ${follow ? 'is-on' : ''}`}
              aria-pressed={follow}
              title="自动滚动到最新日志"
              onClick={() => setFollow((value) => !value)}
            >
              <span className="follow-dot" />
              跟随最新
            </button>
            <button
              type="button"
              className="chip-btn"
              disabled={loading || !selected}
              onClick={() => void loadLog(true)}
            >
              <UiIcon name="refresh" size={14} className={loading ? 'is-spinning' : ''} />
              刷新
            </button>
            <button
              type="button"
              className="chip-btn"
              disabled={!selected}
              onClick={() => void handleOpenFolder()}
            >
              <UiIcon name="external" size={14} />
              打开目录
            </button>
            <button
              type="button"
              className="chip-btn chip-btn--danger"
              disabled={!log?.exists || !selected}
              onClick={() => setClearOpen(true)}
            >
              <UiIcon name="trash" size={14} />
              清空
            </button>
          </div>
        </div>

        <div className="console__meta">
          <div className="usage">
            <div className="usage__bar" aria-hidden="true">
              <span style={{ width: `${log?.exists ? Math.max(activePercent, log.activeSize > 0 ? 1.5 : 0) : 0}%` }} />
            </div>
            <span className="usage__label">
              当前文件 <strong>{formatBytes(log?.activeSize ?? 0)}</strong> / {formatBytes(maxBytes)}
            </span>
          </div>
          <div className="meta-chips">
            {loggingEnabled ? (
              <>
                <span>滚动写入</span>
                <span>每 {formatBytes(maxBytes)} 轮转</span>
                <span>
                  历史 {archiveCount} / {historyLimit} 份
                </span>
                <span>总占用 {formatBytes(log?.totalSize ?? 0)}</span>
              </>
            ) : (
              <>
                <span>日志已关闭</span>
                <span>不写入新日志</span>
                <span>
                  历史 {archiveCount} / {historyLimit} 份
                </span>
                <span>旧日志 {formatBytes(log?.totalSize ?? 0)}</span>
              </>
            )}
          </div>
        </div>

        {log?.truncated && (
          <div className="console__banner">
            <UiIcon name="info" size={14} />
            日志较大，仅显示最近 {viewKb} KB；完整内容请打开日志目录查看。
          </div>
        )}
        {error && (
          <div className="console__banner console__banner--error">
            <UiIcon name="alert" size={14} />
            读取日志失败：{error}
          </div>
        )}

        <div className="console__body">
          {loading && !log ? (
            <div className="console__empty">
              <span className="console-spinner" aria-hidden="true" />
              <strong>正在读取日志…</strong>
            </div>
          ) : selected && content.length > 0 ? (
            <pre className="console__pre" ref={preRef} tabIndex={0}>
              {content}
            </pre>
          ) : selected && !loggingEnabled ? (
            <div className="console__empty">
              <span className="console__empty-icon">
                <UiIcon name="fileText" size={26} />
              </span>
              <strong>此按钮已关闭日志</strong>
            </div>
          ) : selected ? (
            <div className="console__empty">
              <span className="console__empty-icon">
                <UiIcon name="terminal" size={26} />
              </span>
              <strong>{log?.exists ? '日志文件为空' : '还没有执行日志'}</strong>
              <button type="button" className="btn btn--light" onClick={() => void handleRun()}>
                <UiIcon name="play" size={13} />
                {selectedRunning ? '再次运行' : '立即运行一次'}
              </button>
            </div>
          ) : (
            <div className="console__empty">
              <span className="console__empty-icon">
                <UiIcon name="logs" size={26} />
              </span>
              <strong>暂无可查看的日志</strong>
            </div>
          )}
        </div>

        <div className="console__foot">
          <span className="console__foot-path">
            <UiIcon name="fileText" size={13} />
            {log?.directory ? log.directory : '未设置日志目录'}
          </span>
          <span className="console__foot-live">
            <i />
            {!loggingEnabled
              ? '日志已关闭，仅显示已有日志文件'
              : selectedRunning
                ? '正在运行，日志实时追加'
                : '实时监听日志追加'}
          </span>
        </div>
      </section>

      <ConfirmDialog
        open={clearOpen}
        title={`清空「${selected?.name.trim() || '未命名按钮'}」的日志？`}
        description={
          <>
            将删除当前日志与全部历史备份（共 {log?.files.length ?? 0} 个文件），无法恢复。
            按钮配置不会受到影响。
          </>
        }
        confirmLabel="清空日志"
        onCancel={() => setClearOpen(false)}
        onConfirm={() => void handleClear()}
      />
    </div>
  );
}
