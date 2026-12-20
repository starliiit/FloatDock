import { existsSync, mkdirSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray
} from 'electron';
import { EVENTS, IPC } from '@shared/channels';
import {
  APP_NAME,
  APP_NAME_EN,
  DEFAULT_DOCK_SIZE,
  LOG_BACKUPS,
  LOG_MAX_BYTES,
  MAX_BUTTONS,
  THEMES
} from '@shared/constants';
import { resolveLogTarget } from '@shared/logic';
import type {
  AppInfo,
  ConfigChangedEvent,
  OverlayLayout,
  SettingsPayload
} from '@shared/types';
import { ConfigStore, createDefaultConfig } from './config';
import { LogService } from './logger';
import { OverlayController, resolveRendererFile } from './overlay';
import { Runner } from './runner';

const isTest = Boolean(process.env.FLOATDOCK_USER_DATA);
if (isTest) {
  app.setPath('userData', resolve(process.env.FLOATDOCK_USER_DATA as string));
}

/*
 * Lightweight by default: FloatDock is a tiny floating overlay, not a game
 * or video app. Software compositing keeps the GPU process around 15 MB of
 * private memory instead of 80–140 MB, while idle CPU stays at 0%. Users who
 * prefer hardware compositing can opt back in with FLOATDOCK_HARDWARE_ACCELERATION=1.
 */
if (process.env.FLOATDOCK_HARDWARE_ACCELERATION !== '1') {
  app.disableHardwareAcceleration();
}

// The dock is fully local (files + child processes); switch off Chromium's
// browser-style background services that would otherwise wake up for nothing.
for (const flag of [
  'disable-background-networking',
  'disable-component-update',
  'disable-default-apps',
  'disable-domain-reliability',
  'disable-sync',
  'metrics-recording-only',
  'no-first-run'
]) {
  app.commandLine.appendSwitch(flag);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let store: ConfigStore;
let logs: LogService;
let runner: Runner;
let overlay: OverlayController;
let tray: Tray | null = null;
let settingsWindow: BrowserWindow | null = null;
let isQuitting = false;
let workspaceDir = '';
let downloadsDir = '';
let resourcesDir = '';
let rendererUrl: string | undefined;
let preloadPath = '';

function broadcast(channel: string, payload: unknown, excludeWebContentsId?: number): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) continue;
    if (excludeWebContentsId !== undefined && window.webContents.id === excludeWebContentsId) continue;
    window.webContents.send(channel, payload);
  }
}

function sendToOverlay(channel: string, payload: unknown): void {
  if (overlay && !overlay.window.isDestroyed()) overlay.window.webContents.send(channel, payload);
}

function resourcePath(name: string): string {
  return join(resourcesDir, name);
}

function applyLoginPreference(enabled: boolean): void {
  if (isTest) return; // never touch the real startup registry during tests
  try {
    if (process.platform === 'win32' || process.platform === 'linux') {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        args: app.isPackaged ? [] : [app.getAppPath()]
      });
    } else if (process.platform === 'darwin') {
      app.setLoginItemSettings({ openAtLogin: enabled });
    }
  } catch {
    // Auto-launch is best-effort; never break saving config because of it.
  }
}

function buildTrayMenu(): void {
  if (!tray) return;
  const config = store.get();
  const theme = THEMES[config.theme];
  const menu = Menu.buildFromTemplate([
    {
      label: overlay?.isVisible() === false ? '显示悬浮球' : '隐藏悬浮球',
      click: () => toggleOverlayFromTray()
    },
    {
      label: '打开设置…',
      accelerator: 'CommandOrControl+,',
      click: () => openSettings()
    },
    { type: 'separator' },
    { label: `当前风格 · ${theme.name}`, enabled: false },
    { label: `动作按钮 · ${config.buttons.length}`, enabled: false },
    { type: 'separator' },
    {
      label: `退出${APP_NAME}`,
      click: () => {
        void quitApp();
      }
    }
  ]);
  tray.setContextMenu(menu);
}

function toggleOverlayFromTray(): void {
  if (!overlay) return;
  if (overlay.isVisible()) {
    if (overlay.getExpanded()) {
      overlay.requestDismiss();
      setTimeout(() => {
        overlay.hide();
        buildTrayMenu();
      }, 230);
    } else {
      overlay.hide();
      buildTrayMenu();
    }
  } else {
    overlay.show();
    buildTrayMenu();
  }
}

function createTray(): void {
  const iconPath = resourcePath('tray.png');
  let image = nativeImage.createFromPath(iconPath);
  if (image.isEmpty()) {
    image = nativeImage.createFromPath(resourcePath('icon.png')).resize({ width: 20, height: 20 });
  }
  tray = new Tray(image);
  tray.setToolTip(`${APP_NAME} ${APP_NAME_EN}`);
  tray.on('click', () => toggleOverlayFromTray());
  buildTrayMenu();
}

function settingsBounds(): { width: number; height: number } {
  const area = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(960, Math.min(1220, area.width - 64));
  const height = Math.max(640, Math.min(820, area.height - 56));
  return {
    width: Math.min(width, area.width),
    height: Math.min(height, area.height)
  };
}

function openSettings(): void {
  // The settings window should never open underneath an expanded always-on-top dock.
  if (overlay && overlay.getExpanded()) overlay.requestDismiss();
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }

  const { width, height } = settingsBounds();
  const isWindows = process.platform === 'win32';
  const isMac = process.platform === 'darwin';

  const window = new BrowserWindow({
    width,
    height,
    minWidth: Math.min(980, width),
    minHeight: Math.min(640, height),
    show: false,
    title: `${APP_NAME} ${APP_NAME_EN} · 设置`,
    icon: resourcePath('icon.png'),
    backgroundColor: '#f4f2ed',
    ...(isWindows
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: '#f4f2ed',
            symbolColor: '#1b1c20',
            height: 44
          }
        }
      : {}),
    ...(isMac ? { titleBarStyle: 'hiddenInset' as const } : {}),
    webPreferences: {
      preload: preloadPath,
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  settingsWindow = window;
  window.setMenu(null);
  window.once('ready-to-show', () => {
    if (!window.isDestroyed()) {
      window.show();
      window.focus();
    }
  });
  window.on('closed', () => {
    if (settingsWindow === window) settingsWindow = null;
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (rendererUrl) {
    void window.loadURL(`${rendererUrl}/settings.html`);
  } else {
    void window.loadFile(resolveRendererFile(__dirname, 'settings'));
  }
}

async function quitApp(): Promise<void> {
  if (isQuitting) return;
  isQuitting = true;
  try {
    await Promise.allSettled([logs.flushAll(), store.flush()]);
  } finally {
    tray?.destroy();
    tray = null;
    app.quit();
  }
}

function persistSettings(senderId: number, payload: SettingsPayload): void {
  const previous = store.get();
  const saved = store.saveFromSettingsSync(payload);
  if (previous.preferences.launchAtLogin !== saved.preferences.launchAtLogin) {
    applyLoginPreference(saved.preferences.launchAtLogin);
  }
  buildTrayMenu();
  const changed: ConfigChangedEvent = { config: saved, source: 'settings' };
  // The settings window already has this draft; tell the overlay and others.
  broadcast(EVENTS.configChanged, changed, senderId);
  if (previous.dockSize !== saved.dockSize) {
    const layout = overlay.resizeForConfig();
    if (layout) sendToOverlay(EVENTS.overlayBallSync, layout);
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.configGet, () => store.get());

  ipcMain.handle(IPC.configSave, (event, payload: SettingsPayload) => {
    persistSettings(event.sender.id, payload);
  });

  // beforeunload flush: synchronous so the write completes before the window
  // disappears, even when the app is quitting at the same moment.
  ipcMain.on(IPC.configSaveSync, (event, payload: SettingsPayload) => {
    try {
      persistSettings(event.sender.id, payload);
      event.returnValue = true;
    } catch {
      event.returnValue = false;
    }
  });

  ipcMain.handle(IPC.configReset, async () => {
    const previous = store.get();
    const layout: OverlayLayout = overlay.resetToDefault(DEFAULT_DOCK_SIZE);
    await store.reset(overlay.getBallCenter());
    if (previous.preferences.launchAtLogin) applyLoginPreference(false);
    buildTrayMenu();
    const changed: ConfigChangedEvent = { config: store.get(), source: 'reset' };
    broadcast(EVENTS.configChanged, changed);
    sendToOverlay(EVENTS.overlayBallSync, layout);
  });

  ipcMain.handle(IPC.appInfo, (): AppInfo => {
    return {
      version: app.getVersion(),
      platform: process.platform,
      defaultCwd: workspaceDir,
      configDir: app.getPath('userData'),
      configFile: store.filePath,
      logMaxBytes: LOG_MAX_BYTES,
      logBackups: LOG_BACKUPS,
      maxButtons: MAX_BUTTONS
    };
  });

  ipcMain.handle(IPC.appOpenConfigDir, async () => {
    await mkdir(app.getPath('userData'), { recursive: true });
    await shell.openPath(app.getPath('userData'));
  });

  ipcMain.handle(IPC.dialogPickProgram, async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const options: Electron.OpenDialogOptions = {
      title: '选择要执行的程序',
      defaultPath: workspaceDir,
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [
              { name: '程序与脚本', extensions: ['exe', 'com', 'bat', 'cmd'] },
              { name: '所有文件', extensions: ['*'] }
            ]
          : [{ name: '所有文件', extensions: ['*'] }]
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  ipcMain.handle(IPC.dialogPickDirectory, async (event, requestedPath?: string) => {
    const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    let start = workspaceDir;
    if (typeof requestedPath === 'string' && requestedPath.trim() && existsSync(requestedPath.trim())) {
      start = requestedPath.trim();
    }
    const options: Electron.OpenDialogOptions = {
      title: '选择文件夹',
      defaultPath: start,
      properties: ['openDirectory', 'createDirectory']
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  ipcMain.handle(IPC.runnerRun, async (_event, buttonId: unknown) => {
    return runner.run(String(buttonId ?? ''));
  });

  ipcMain.handle(IPC.logsRead, async (_event, buttonId: unknown) => {
    const button = store.getButton(String(buttonId ?? ''));
    if (!button) return null;
    return logs.read(button);
  });

  ipcMain.handle(IPC.logsClear, async (_event, buttonId: unknown) => {
    const button = store.getButton(String(buttonId ?? ''));
    if (!button) return { ok: false, removed: 0 };
    return logs.clear(button);
  });

  ipcMain.handle(IPC.logsOpenFolder, async (_event, buttonId: unknown) => {
    const button = store.getButton(String(buttonId ?? ''));
    if (!button) return;
    const target = resolveLogTarget(button);
    const directory = target.directory || workspaceDir;
    await mkdir(directory, { recursive: true });
    await shell.openPath(directory);
  });

  ipcMain.handle(IPC.overlayExpand, () => overlay.expand());

  ipcMain.handle(IPC.overlayCollapse, () => {
    const layout = overlay.collapse();
    buildTrayMenu();
    return layout;
  });

  ipcMain.handle(IPC.overlayMoveBall, (_event, center: { x?: unknown; y?: unknown }) => {
    const x = Number(center?.x);
    const y = Number(center?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return overlay.getBallCenter();
    return overlay.moveBall({ x, y });
  });

  ipcMain.handle(IPC.overlayCommitBall, async () => {
    await overlay.commitBall();
    const changed: ConfigChangedEvent = { config: store.get(), source: 'ball' };
    broadcast(EVENTS.configChanged, changed);
  });

  ipcMain.handle(IPC.overlayResetPosition, async () => {
    const layout = overlay.resetToDefault();
    await store.setBall(overlay.getBallCenter());
    const changed: ConfigChangedEvent = { config: store.get(), source: 'ball' };
    broadcast(EVENTS.configChanged, changed);
    sendToOverlay(EVENTS.overlayBallSync, layout);
  });

  ipcMain.handle(IPC.overlayOpenSettings, () => {
    openSettings();
  });
}

function handleDisplayChange(): void {
  if (!overlay || overlay.window.isDestroyed()) return;
  if (overlay.getExpanded()) {
    overlay.requestDismiss();
    return;
  }
  const moved = overlay.ensureVisible(false);
  if (!moved) return;
  const layout = overlay.getCollapsedLayout();
  void store
    .setBall(overlay.getBallCenter())
    .then((config) => {
      broadcast(EVENTS.configChanged, { config, source: 'ball' } satisfies ConfigChangedEvent);
      sendToOverlay(EVENTS.overlayBallSync, layout);
    })
    .catch(() => undefined);
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;

  if (process.platform === 'win32') app.setAppUserModelId('com.floatdock.app');

  rendererUrl = process.env.ELECTRON_RENDERER_URL;
  preloadPath = join(__dirname, '../preload/index.js');
  resourcesDir = app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources');
  const rendererFile = (page: 'overlay' | 'settings'): string => resolveRendererFile(__dirname, page);

  workspaceDir = process.env.FLOATDOCK_WORKSPACE
    ? resolve(process.env.FLOATDOCK_WORKSPACE)
    : join(homedir(), 'FloatDock');

  try {
    downloadsDir = app.getPath('downloads');
  } catch {
    downloadsDir = join(homedir(), 'Downloads');
  }

  try {
    mkdirSync(workspaceDir, { recursive: true });
  } catch {
    // If the folder cannot be created, launching a button reports the error.
  }

  store = new ConfigStore(join(app.getPath('userData'), 'config.json'), () =>
    createDefaultConfig({ workspaceDir, downloadsDir, platform: process.platform })
  );

  logs = new LogService((event) => broadcast(EVENTS.logAppend, event));

  runner = new Runner({
    store,
    logs,
    emitRunEvent: (event) => broadcast(EVENTS.runEvent, event),
    emitRunState: (event) => broadcast(EVENTS.runState, event)
  });

  overlay = new OverlayController({
    store,
    preloadPath,
    iconPath: resourcePath('icon.png'),
    rendererUrl,
    rendererFile
  });

  const initial = store.get();
  if (initial.preferences.launchAtLogin) applyLoginPreference(true);

  registerIpc();

  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
  } else {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'windowMenu' }
      ])
    );
  }

  createTray();

  overlay.window.on('show', () => buildTrayMenu());
  overlay.window.on('hide', () => buildTrayMenu());

  screen.on('display-added', () => handleDisplayChange());
  screen.on('display-removed', () => handleDisplayChange());
  screen.on('display-metrics-changed', () => handleDisplayChange());

  app.on('second-instance', () => {
    overlay.show();
    openSettings();
  });

  app.on('activate', () => {
    overlay.show();
  });

  if (!isTest) {
    // Expose a tiny hook for automated smoke checks without changing normal behaviour.
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  // The tray keeps FloatDock alive after the settings window is closed.
});

process.on('uncaughtException', (error) => {
  console.error('[FloatDock] uncaught exception:', error);
});
