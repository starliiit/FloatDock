import { join } from 'node:path';
import { BrowserWindow, screen } from 'electron';
import { EVENTS } from '@shared/channels';
import {
  clampCollapsedBallCenter,
  computeCollapsedBounds,
  computeExpandedLayout,
  defaultBallCenter,
  dockMetrics,
  normalizeDockSize
} from '@shared/logic';
import type { OverlayBallResult, OverlayLayout } from '@shared/types';
import type { ConfigStore } from './config';

export interface OverlayOptions {
  store: ConfigStore;
  preloadPath: string;
  iconPath: string;
  rendererUrl?: string;
  rendererFile: (page: 'overlay' | 'settings') => string;
}

export class OverlayController {
  readonly window: BrowserWindow;
  private ballCenter: { x: number; y: number };
  private expanded = false;

  constructor(private readonly options: OverlayOptions) {
    this.ballCenter = this.resolveInitialCenter();
    const dockSize = this.options.store.get().dockSize;
    const bounds = computeCollapsedBounds(this.ballCenter, dockSize);
    this.ballCenter = {
      x: bounds.bounds.x + bounds.ball.x,
      y: bounds.bounds.y + bounds.ball.y
    };

    this.window = new BrowserWindow({
      ...bounds.bounds,
      // Empty title: Windows shows a native tooltip with the window title when
      // hovering a borderless top-level window, which looked like a stray
      // "FloatDock" label above the ball.
      title: '',
      icon: options.iconPath,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      focusable: true,
      roundedCorners: false,
      // Avoid the native WS_THICKFRAME resize frame on Windows: this overlay
      // never resizes from its edges, and the frame can leave a fallback
      // native title bar strip above the transparent window after blur.
      ...(process.platform === 'win32' ? { thickFrame: false } : {}),
      webPreferences: {
        preload: options.preloadPath,
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    });

    this.window.on('page-title-updated', (event) => {
      event.preventDefault();
      this.window.setTitle('');
    });

    this.window.setMenu(null);
    this.window.setAlwaysOnTop(true, 'floating');
    this.window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    this.window.setIgnoreMouseEvents(false);

    this.window.once('ready-to-show', () => {
      if (this.window.isDestroyed()) return;
      this.suppressNativeTitleBar();
      this.window.showInactive();
    });

    this.window.on('focus', () => {
      this.suppressNativeTitleBar();
    });

    this.window.on('blur', () => {
      // Electron on Windows can draw a fallback native title-bar strip at the
      // top of a frameless/transparent window after it loses focus. Re-applying
      // the non-maximizable/minimizable flags forces the frame to be dropped.
      this.suppressNativeTitleBar();
      if (!this.expanded) return;
      const config = this.options.store.get();
      if (config.preferences.autoCollapse) {
        this.window.webContents.send(EVENTS.overlayDismiss);
      }
    });

    this.window.on('closed', () => {
      // handled during app shutdown
    });

    this.window.webContents.on('will-navigate', (event) => event.preventDefault());
    this.window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    if (options.rendererUrl) {
      void this.window.loadURL(`${options.rendererUrl}/overlay.html`);
    } else {
      void this.window.loadFile(options.rendererFile('overlay'));
    }
  }

  private resolveInitialCenter(): { x: number; y: number } {
    const config = this.options.store.get();
    const saved = config.ball;
    if (saved.x !== null && saved.y !== null) {
      const point = { x: saved.x, y: saved.y };
      const workArea = screen.getDisplayNearestPoint({
        x: Math.round(point.x),
        y: Math.round(point.y)
      }).workArea;
      return clampCollapsedBallCenter(point, workArea, config.dockSize);
    }
    return defaultBallCenter(screen.getPrimaryDisplay().workArea, config.dockSize);
  }

  private currentDockSize(): number {
    return this.options.store.get().dockSize;
  }

  /** Removes the native fallback title-bar strip some Windows setups draw on blur. */
  private suppressNativeTitleBar(): void {
    if (process.platform !== 'win32' || this.window.isDestroyed()) return;
    this.window.setMaximizable(false);
    this.window.setMinimizable(false);
    this.window.setFullScreenable(false);
  }

  getBallCenter(): { x: number; y: number } {
    return { ...this.ballCenter };
  }

  setBallCenterRuntime(center: { x: number; y: number }): void {
    this.ballCenter = { ...center };
    this.options.store.setRuntimeBall(this.ballCenter);
  }

  /** Keeps the collapsed ball inside a currently connected display. */
  ensureVisible(persist = false): boolean {
    const size = this.currentDockSize();
    const nearest = screen.getDisplayNearestPoint({
      x: Math.round(this.ballCenter.x),
      y: Math.round(this.ballCenter.y)
    });
    const clamped = clampCollapsedBallCenter(this.ballCenter, nearest.workArea, size);
    const moved = Math.abs(clamped.x - this.ballCenter.x) > 0.01 || Math.abs(clamped.y - this.ballCenter.y) > 0.01;
    if (!moved) return false;

    const { bounds, ball } = computeCollapsedBounds(clamped, size);
    this.ballCenter = { x: bounds.x + ball.x, y: bounds.y + ball.y };
    this.options.store.setRuntimeBall(this.ballCenter);
    if (!this.expanded && !this.window.isDestroyed()) this.window.setBounds(bounds);
    if (persist) void this.options.store.setBall(this.ballCenter).catch(() => undefined);
    return true;
  }

  /** Resizes the collapsed window around the current ball centre after a size change. */
  resizeForConfig(): OverlayLayout | null {
    if (this.expanded) return null;
    const size = this.currentDockSize();
    const nearest = screen.getDisplayNearestPoint({
      x: Math.round(this.ballCenter.x),
      y: Math.round(this.ballCenter.y)
    });
    const clamped = clampCollapsedBallCenter(this.ballCenter, nearest.workArea, size);
    const { bounds, ball } = computeCollapsedBounds(clamped, size);
    this.ballCenter = { x: bounds.x + ball.x, y: bounds.y + ball.y };
    if (!this.window.isDestroyed()) this.window.setBounds(bounds);
    this.options.store.setRuntimeBall(this.ballCenter);
    return this.getCollapsedLayout();
  }

  expand(): OverlayLayout {
    const nearest = screen.getDisplayNearestPoint({
      x: Math.round(this.ballCenter.x),
      y: Math.round(this.ballCenter.y)
    });
    const { bounds, layout } = computeExpandedLayout(
      this.ballCenter,
      nearest.workArea,
      this.currentDockSize()
    );
    this.expanded = true;
    if (!this.window.isDestroyed()) {
      this.window.setBounds(bounds);
      // Keep renderer and main in sync with any rounding of window bounds.
      this.ballCenter = {
        x: bounds.x + layout.ballX,
        y: bounds.y + layout.ballY
      };
      this.options.store.setRuntimeBall(this.ballCenter);
    }
    return layout;
  }

  collapse(): OverlayLayout {
    const size = this.currentDockSize();
    const metrics = dockMetrics(size);
    const nearest = screen.getDisplayNearestPoint({
      x: Math.round(this.ballCenter.x),
      y: Math.round(this.ballCenter.y)
    });
    const clamped = clampCollapsedBallCenter(this.ballCenter, nearest.workArea, size);
    const { bounds, ball } = computeCollapsedBounds(clamped, size);
    this.ballCenter = { x: bounds.x + ball.x, y: bounds.y + ball.y };
    this.expanded = false;
    if (!this.window.isDestroyed()) {
      this.window.setBounds(bounds);
    }
    this.options.store.setRuntimeBall(this.ballCenter);

    return {
      width: metrics.collapsedSize,
      height: metrics.collapsedSize,
      ballX: ball.x,
      ballY: ball.y,
      corner: {
        horizontal: this.ballCenter.x < nearest.workArea.x + nearest.workArea.width / 2 ? 'left' : 'right',
        vertical: this.ballCenter.y < nearest.workArea.y + nearest.workArea.height / 2 ? 'top' : 'bottom'
      }
    };
  }

  moveBall(center: OverlayBallResult): OverlayBallResult {
    if (this.expanded) return { ...this.ballCenter };
    const size = this.currentDockSize();
    const nearest = screen.getDisplayNearestPoint({
      x: Math.round(center.x),
      y: Math.round(center.y)
    });
    const clamped = clampCollapsedBallCenter(center, nearest.workArea, size);
    const { bounds, ball } = computeCollapsedBounds(clamped, size);
    this.ballCenter = { x: bounds.x + ball.x, y: bounds.y + ball.y };
    if (!this.window.isDestroyed()) this.window.setBounds(bounds);
    this.options.store.setRuntimeBall(this.ballCenter);
    return { ...this.ballCenter };
  }

  async commitBall(): Promise<void> {
    await this.options.store.setBall(this.ballCenter);
  }

  /** Moves the ball back to the bottom-right of the primary display. */
  resetToDefault(dockSize: number = this.currentDockSize()): OverlayLayout {
    const size = normalizeDockSize(dockSize);
    const { collapsedSize } = dockMetrics(size);
    const center = defaultBallCenter(screen.getPrimaryDisplay().workArea, size);
    const { bounds, ball } = computeCollapsedBounds(center, size);
    const local = { x: bounds.x + ball.x, y: bounds.y + ball.y };
    this.ballCenter = local;
    this.options.store.setRuntimeBall(local);
    if (this.expanded) {
      this.requestDismiss();
    } else if (!this.window.isDestroyed()) {
      this.window.setBounds(bounds);
    }

    return {
      width: collapsedSize,
      height: collapsedSize,
      ballX: ball.x,
      ballY: ball.y,
      corner: { horizontal: 'right', vertical: 'bottom' }
    };
  }

  getExpanded(): boolean {
    return this.expanded;
  }

  /** Layout of the ball in its collapsed window at the current position. */
  getCollapsedLayout(): OverlayLayout {
    const size = this.currentDockSize();
    const { collapsedSize } = dockMetrics(size);
    const nearest = screen.getDisplayNearestPoint({
      x: Math.round(this.ballCenter.x),
      y: Math.round(this.ballCenter.y)
    });
    const { ball } = computeCollapsedBounds(this.ballCenter, size);
    return {
      width: collapsedSize,
      height: collapsedSize,
      ballX: ball.x,
      ballY: ball.y,
      corner: {
        horizontal: this.ballCenter.x < nearest.workArea.x + nearest.workArea.width / 2 ? 'left' : 'right',
        vertical: this.ballCenter.y < nearest.workArea.y + nearest.workArea.height / 2 ? 'top' : 'bottom'
      }
    };
  }

  requestDismiss(): void {
    if (!this.window.isDestroyed() && this.expanded) {
      this.window.webContents.send(EVENTS.overlayDismiss);
    }
  }

  hide(): void {
    if (this.window.isDestroyed()) return;
    this.window.hide();
  }

  show(): void {
    if (this.window.isDestroyed()) return;
    this.window.showInactive();
    this.window.setAlwaysOnTop(true, 'floating');
    this.suppressNativeTitleBar();
  }

  toggleVisibility(): void {
    if (this.window.isDestroyed()) return;
    if (this.window.isVisible()) this.hide();
    else this.show();
  }

  isVisible(): boolean {
    return !this.window.isDestroyed() && this.window.isVisible();
  }
}

export function resolveRendererFile(baseDir: string, page: 'overlay' | 'settings'): string {
  return join(baseDir, '../renderer', `${page}.html`);
}
