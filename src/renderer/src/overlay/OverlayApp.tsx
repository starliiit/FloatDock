import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent
} from 'react';
import { flushSync } from 'react-dom';
import { OVERLAY } from '@shared/constants';
import {
  clampCollapsedBallCenter,
  computeCollapsedBounds,
  computeExpandedLayout,
  dockMetrics,
  isScriptTask,
  type Area
} from '@shared/logic';
import type { DockConfig, OverlayLayout } from '@shared/types';
import { ActionGlyph } from '../components/ActionGlyph';
import { BallMark } from '../components/BallMark';
import { UiIcon } from '../components/UiIcon';

type Phase = 'collapsed' | 'expanding' | 'expanded' | 'collapsing';

interface ToastState {
  key: number;
  text: string;
  /** Shorter wording used by the compact pill above the ball while collapsed. */
  shortText?: string;
  tone: 'ok' | 'error';
}

interface DragState {
  pointerId: number;
  startPointerX: number;
  startPointerY: number;
  startBallX: number;
  startBallY: number;
  moved: boolean;
  latestTarget: { x: number; y: number } | null;
  raf: number;
}

const COLLAPSED_LAYOUT: OverlayLayout = {
  width: OVERLAY.collapsedSize,
  height: OVERLAY.collapsedSize,
  ballX: OVERLAY.collapsedSize / 2,
  ballY: OVERLAY.collapsedSize / 2,
  corner: { horizontal: 'right', vertical: 'bottom' }
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function columnsFor(count: number): number {
  if (count <= 4) return Math.max(1, count);
  if (count <= 6) return 3;
  return 4;
}

function currentWorkArea(): Area {
  const screenInfo = window.screen as Screen & { availLeft?: number; availTop?: number };
  const width = screenInfo.availWidth || screenInfo.width || window.innerWidth;
  const height = screenInfo.availHeight || screenInfo.height || window.innerHeight;
  return {
    x: screenInfo.availLeft || 0,
    y: screenInfo.availTop || 0,
    width,
    height
  };
}

export function OverlayApp(): React.JSX.Element {
  const [config, setConfig] = useState<DockConfig | null>(null);
  const [layout, setLayout] = useState<OverlayLayout>(COLLAPSED_LAYOUT);
  const [phase, setPhase] = useState<Phase>('collapsed');
  const [running, setRunning] = useState<Record<string, number>>({});
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [ballHidden, setBallHidden] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const phaseRef = useRef<Phase>('collapsed');
  const layoutRef = useRef<OverlayLayout>(COLLAPSED_LAYOUT);
  const configRef = useRef<DockConfig | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const launchTimerRef = useRef<number | null>(null);

  const applyPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const applyLayout = useCallback((next: OverlayLayout) => {
    layoutRef.current = next;
    setLayout(next);
  }, []);

  const showToast = useCallback(
    (text: string, tone: ToastState['tone'] = 'ok', durationMs?: number, shortText?: string) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ key: Date.now() + Math.random(), text, tone, shortText });
      toastTimerRef.current = window.setTimeout(
        () => setToast(null),
        durationMs ?? (tone === 'error' ? 3600 : 2100)
      );
    },
    []
  );

  const expandDock = useCallback(async () => {
    if (phaseRef.current !== 'collapsed') return;
    const size = configRef.current?.dockSize ?? OVERLAY.ballSize;
    const previous = layoutRef.current;
    const ballCenter = {
      x: window.screenX + previous.ballX,
      y: window.screenY + previous.ballY
    };
    // Compute the expanded ball position in the same coordinate space as the
    // main process, then hide the ball and wait until a fully transparent
    // collapsed frame has been committed BEFORE asking Windows/WebView2 to
    // enlarge the window. Otherwise the OS/WebView2 can briefly show a stale
    // copy of the old collapsed frame (ball + theme background) in the
    // top-left corner of the enlarged window, which is especially visible
    // right after switching themes or after repeated expand/collapse cycles.
    const optimistic = computeExpandedLayout(ballCenter, currentWorkArea(), size).layout;
    flushSync(() => {
      setBallHidden(true);
      applyLayout(optimistic);
      applyPhase('expanding');
    });
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    try {
      const next = await window.dock.overlay.expand();
      flushSync(() => {
        applyLayout(next);
        applyPhase('expanded');
        setBallHidden(false);
      });
    } catch {
      flushSync(() => {
        applyLayout(previous);
        applyPhase('collapsed');
        setBallHidden(false);
      });
    }
  }, [applyLayout, applyPhase]);

  const collapseDock = useCallback(async () => {
    if (phaseRef.current !== 'expanded') return;
    applyPhase('collapsing');
    setDragging(false);
    await delay(175);
    const size = configRef.current?.dockSize ?? OVERLAY.ballSize;
    const previous = layoutRef.current;
    const area = currentWorkArea();
    const ballCenter = {
      x: window.screenX + previous.ballX,
      y: window.screenY + previous.ballY
    };
    const metrics = dockMetrics(size);
    const clamped = clampCollapsedBallCenter(ballCenter, area, size);
    const bounds = computeCollapsedBounds(clamped, size);
    const optimistic: OverlayLayout = {
      width: metrics.collapsedSize,
      height: metrics.collapsedSize,
      ballX: bounds.ball.x,
      ballY: bounds.ball.y,
      corner: {
        horizontal: ballCenter.x < area.x + area.width / 2 ? 'left' : 'right',
        vertical: ballCenter.y < area.y + area.height / 2 ? 'top' : 'bottom'
      }
    };
    // Hide the ball for the resize IPC and pre-apply the collapsed layout so
    // the smaller window never shows the expanded-local ball at the top-left.
    flushSync(() => {
      setBallHidden(true);
      applyLayout(optimistic);
    });
    try {
      const next = await window.dock.overlay.collapse();
      flushSync(() => {
        applyLayout(next);
        setBallHidden(false);
      });
    } catch {
      flushSync(() => {
        setBallHidden(false);
      });
    } finally {
      applyPhase('collapsed');
    }
  }, [applyLayout, applyPhase]);

  /* ----------------------------- bootstrap ----------------------------- */
  useEffect(() => {
    let cancelled = false;
    void window.dock.config.get().then((loaded) => {
      if (cancelled) return;
      configRef.current = loaded;
      setConfig(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /* ------------------------------- events ------------------------------ */
  useEffect(() => {
    const offConfig = window.dock.config.onChanged((event) => {
      if (event.source === 'ball') return;
      configRef.current = event.config;
      setConfig(event.config);
    });
    const offDismiss = window.dock.overlay.onDismiss(() => {
      void collapseDock();
    });
    const offSync = window.dock.overlay.onBallSync((next) => {
      if (phaseRef.current === 'collapsed') {
        applyLayout(next);
      }
    });
    const offRun = window.dock.runner.onEvent((event) => {
      if (event.type === 'started') {
        setLaunchingId(null);
        const name = configRef.current?.buttons.find((entry) => entry.id === event.buttonId)?.name;
        showToast(name ? `已启动 · ${name}` : '程序已启动');
      } else if (event.type === 'exited') {
        const button = configRef.current?.buttons.find((entry) => entry.id === event.buttonId);
        if (button && isScriptTask(button)) {
          const label = button.name.trim() || '未命名按钮';
          if (event.code === 0) {
            showToast(`「${label}」已完成`, 'ok', 3600, `已完成 · ${label}`);
          } else {
            showToast(
              `「${label}」执行失败（退出码 ${event.code ?? '未知'}）`,
              'error',
              4200,
              `执行失败 · ${label}`
            );
          }
        }
      } else if (event.type === 'error') {
        setLaunchingId(null);
        showToast(event.message ?? '启动失败', 'error');
      }
    });
    const offState = window.dock.runner.onState((event) => {
      setRunning((previous) => {
        const next = { ...previous };
        if (event.running > 0) next[event.buttonId] = event.running;
        else delete next[event.buttonId];
        return next;
      });
    });
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && phaseRef.current === 'expanded') {
        event.preventDefault();
        void collapseDock();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      offConfig();
      offDismiss();
      offSync();
      offRun();
      offState();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [applyLayout, collapseDock, showToast]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
      if (dragRef.current?.raf) cancelAnimationFrame(dragRef.current.raf);
    };
  }, []);

  /* Keep the collapsed renderer centred after the main process resizes the
     window for a new dock size (initial load or settings change). */
  const dockSize = config?.dockSize ?? OVERLAY.ballSize;
  useEffect(() => {
    if (!config) return;
    if (phaseRef.current !== 'collapsed') return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (!width || !height) return;
    const current = layoutRef.current;
    applyLayout({
      width,
      height,
      ballX: width / 2,
      ballY: height / 2,
      corner: current.corner
    });
  }, [config, dockSize, applyLayout]);

  /* ------------------------------- actions ----------------------------- */
  const handleLaunch = useCallback(
    async (buttonId: string) => {
      if (phaseRef.current !== 'expanded') return;
      setLaunchingId(buttonId);
      if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
      launchTimerRef.current = window.setTimeout(() => setLaunchingId(null), 5000);
      try {
        const result = await window.dock.runner.run(buttonId);
        if (!result.ok) {
          setLaunchingId(null);
          showToast(result.error ?? '启动失败', 'error');
        }
      } catch (error) {
        setLaunchingId(null);
        showToast(`启动失败：${(error as Error).message}`, 'error');
      }
    },
    [showToast]
  );

  const handleOpenSettings = useCallback(async () => {
    if (phaseRef.current === 'expanded') {
      await collapseDock();
    }
    await window.dock.overlay.openSettings();
  }, [collapseDock]);

  const handleContextMenu = useCallback(
    (event: ReactMouseEvent) => {
      event.preventDefault();
      const target = event.target as Element | null;
      const interactive = Boolean(
        target && typeof target.closest === 'function' && target.closest('[data-interactive]')
      );
      if (interactive) {
        void handleOpenSettings();
      } else if (phaseRef.current === 'expanded') {
        void collapseDock();
      }
    },
    [collapseDock, handleOpenSettings]
  );

  /** A click on the transparent margin around the dock closes it, popover-style. */
  const handleRootPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || phaseRef.current !== 'expanded') return;
    const target = event.target as Element | null;
    const interactive = Boolean(
      target && typeof target.closest === 'function' && target.closest('[data-interactive]')
    );
    if (!interactive) void collapseDock();
  };

  /* -------------------------------- drag ------------------------------- */
  const handleBallPointerDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    suppressClickRef.current = false;
    if (event.button !== 0) return;
    if (phaseRef.current !== 'collapsed' && phaseRef.current !== 'expanded') return;
    const button = event.currentTarget;
    const rect = button.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    // Screen-space centre of the visible ball at the start of the drag gesture.
    const startBallX = event.screenX + (rect.width / 2 - localX);
    const startBallY = event.screenY + (rect.height / 2 - localY);

    dragRef.current = {
      pointerId: event.pointerId,
      startPointerX: event.screenX,
      startPointerY: event.screenY,
      startBallX,
      startBallY,
      moved: false,
      latestTarget: null,
      raf: 0
    };
    try {
      button.setPointerCapture(event.pointerId);
    } catch {
      // pointer capture is optional for the click to still work
    }
  };

  const handleBallPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // The ball can only be dragged while the dock is collapsed.
    if (phaseRef.current !== 'collapsed') return;
    const dx = event.screenX - drag.startPointerX;
    const dy = event.screenY - drag.startPointerY;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      setDragging(true);
    }
    drag.latestTarget = { x: drag.startBallX + dx, y: drag.startBallY + dy };
    if (drag.raf) return;
    drag.raf = requestAnimationFrame(() => {
      const current = dragRef.current;
      if (!current) return;
      current.raf = 0;
      if (current.latestTarget) {
        void window.dock.overlay.moveBall(current.latestTarget).catch(() => undefined);
      }
    });
  };

  const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.raf) {
      cancelAnimationFrame(drag.raf);
      drag.raf = 0;
    }
    if (drag.moved) {
      suppressClickRef.current = true;
      const target = drag.latestTarget;
      if (target) {
        void window.dock.overlay
          .moveBall(target)
          .then(() => window.dock.overlay.commitBall())
          .catch(() => undefined);
      }
      setDragging(false);
    } else if (event.type === 'pointerup') {
      // Toggle on pointerup so the very first click also works when Windows
      // uses it to activate the floating window and swallows the click event.
      suppressClickRef.current = true;
      if (phaseRef.current === 'collapsed') void expandDock();
      else if (phaseRef.current === 'expanded') void collapseDock();
    }
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // already released
    }
  };

  const handleBallClick = (): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    // Keyboard activation (Enter / Space) arrives here without pointer events.
    if (phaseRef.current === 'collapsed') void expandDock();
    else if (phaseRef.current === 'expanded') void collapseDock();
  };

  /* ------------------------------- render ------------------------------ */
  const theme = config?.theme ?? 'neu';
  const buttons = config?.buttons ?? [];
  const columns = columnsFor(buttons.length);
  const isLeaving = phase === 'collapsing';
  const clusterVisible = phase === 'expanded' || phase === 'collapsing';
  const corner = layout.corner;
  const horizontal = corner.horizontal;
  const vertical = corner.vertical;
  const effectiveDockSize =
    typeof dockSize === 'number' && Number.isFinite(dockSize) ? dockSize : OVERLAY.ballSize;
  // The whole dock is authored in base CSS px (ball/tile = 68) and uniformly
  // zoomed, while window bounds returned by the main process are real px.
  const zoom = Math.max(0.1, effectiveDockSize / OVERLAY.ballSize);
  const baseWidth = layout.width / zoom;
  const baseHeight = layout.height / zoom;
  const baseBallX = layout.ballX / zoom;
  const baseBallY = layout.ballY / zoom;

  const rootStyle = useMemo(
    () =>
      ({
        '--zoom': zoom,
        '--ball-size': `${OVERLAY.ballSize}px`,
        '--gap': `${OVERLAY.clusterGap}px`
      }) as CSSProperties,
    [zoom]
  );

  const clusterStyle = useMemo(() => {
    const radius = OVERLAY.ballRadius;
    const gap = OVERLAY.clusterGap;
    const style: Record<string, string> = {
      '--enter-x': horizontal === 'left' ? '-14px' : '14px',
      '--enter-y': vertical === 'top' ? '-14px' : '14px'
    };
    if (horizontal === 'left') style.left = `${baseBallX - radius}px`;
    else style.right = `${baseWidth - (baseBallX + radius)}px`;
    if (vertical === 'top') style.top = `${baseBallY + radius + gap}px`;
    else style.bottom = `${baseHeight - baseBallY + radius + gap}px`;
    return style as CSSProperties;
  }, [horizontal, baseBallX, baseBallY, baseHeight, baseWidth, vertical]);

  const ballStyle = useMemo(
    () =>
      ({
        left: baseBallX,
        top: baseBallY
      }) as CSSProperties,
    [baseBallX, baseBallY]
  );

  return (
    <div
      className={`overlay theme-${theme}`}
      data-phase={phase}
      data-corner={`${horizontal}-${vertical}`}
      data-ball-shape={config?.ballShape ?? 'circle'}
      data-dock-size={effectiveDockSize}
      data-ball-hidden={ballHidden ? 'true' : undefined}
      style={rootStyle}
      onPointerDown={handleRootPointerDown}
      onContextMenu={handleContextMenu}
    >
      <div className="ball-anchor" data-interactive style={ballStyle}>
        <button
          type="button"
          className={`ball ${dragging ? 'is-dragging' : ''}`}
          aria-label={phase === 'expanded' ? '收起按钮' : '展开按钮（按住可拖动，右键打开设置）'}
          aria-expanded={phase === 'expanded'}
          onPointerDown={handleBallPointerDown}
          onPointerMove={handleBallPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onClick={handleBallClick}
        >
          <span className="ball__decor" aria-hidden="true" />
          <BallMark logo={config?.logo ?? 'orbit'} open={phase === 'expanded'} />
          <span className="ball__dot" aria-hidden="true" />
        </button>
      </div>

      {clusterVisible && (
        <div
          className={`cluster ${isLeaving ? 'is-leaving' : ''}`}
          data-interactive
          style={clusterStyle}
        >
          <div className="cluster__grid" style={{ '--cols': columns } as CSSProperties}>
            {buttons.map((button, index) => {
              const isRunning = (running[button.id] ?? 0) > 0;
              const isLaunching = launchingId === button.id;
              return (
                <button
                  key={button.id}
                  type="button"
                  className={`tile ${isRunning ? 'is-running' : ''} ${isLaunching ? 'is-launching' : ''}`}
                  style={{ '--i': index } as CSSProperties}
                  aria-label={`${button.name || '未命名按钮'}，${button.program || '未配置程序'}`}
                  onClick={() => void handleLaunch(button.id)}
                >
                  <span className="tile__index" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="tile__face">
                    <ActionGlyph icon={button.icon} className="tile__glyph" />
                  </span>
                  <span className="tile__name">{button.name || '未命名'}</span>
                  <span className="tile__status" aria-hidden="true" />
                </button>
              );
            })}
            {buttons.length === 0 && (
              <div className="cluster__empty">
                <strong>还没有按钮</strong>
                <span>右键打开设置添加第一个动作</span>
              </div>
            )}
          </div>
        </div>
      )}

      {toast && (phase === 'expanded' || phase === 'collapsed') && (
        <div
          key={toast.key}
          className={`toast toast--${toast.tone} ${phase === 'collapsed' ? 'toast--ball' : ''}`.trim()}
          role="status"
          aria-live="polite"
        >
          <UiIcon name={toast.tone === 'error' ? 'alert' : 'check'} size={14} />
          <span>{phase === 'collapsed' && toast.shortText ? toast.shortText : toast.text}</span>
        </div>
      )}
    </div>
  );
}
