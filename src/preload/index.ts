import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { EVENTS, IPC } from '@shared/channels';
import type {
  AppInfo,
  ConfigChangedEvent,
  DockApi,
  DockConfig,
  LogAppendEvent,
  LogClearResult,
  LogReadResult,
  OverlayBallResult,
  OverlayLayout,
  RunEvent,
  RunResult,
  RunStateEvent,
  SettingsPayload
} from '@shared/types';

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: T): void => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const api: DockApi = {
  config: {
    get: () => ipcRenderer.invoke(IPC.configGet) as Promise<DockConfig>,
    save: (payload: SettingsPayload) => ipcRenderer.invoke(IPC.configSave, payload) as Promise<void>,
    saveSync: (payload: SettingsPayload) =>
      Boolean(ipcRenderer.sendSync(IPC.configSaveSync, payload)),
    reset: () => ipcRenderer.invoke(IPC.configReset) as Promise<void>,
    onChanged: (listener: (event: ConfigChangedEvent) => void) =>
      subscribe<ConfigChangedEvent>(EVENTS.configChanged, listener)
  },
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo) as Promise<AppInfo>,
    openConfigDir: () => ipcRenderer.invoke(IPC.appOpenConfigDir) as Promise<void>
  },
  dialog: {
    pickProgram: () => ipcRenderer.invoke(IPC.dialogPickProgram) as Promise<string | null>,
    pickDirectory: (defaultPath?: string) =>
      ipcRenderer.invoke(IPC.dialogPickDirectory, defaultPath) as Promise<string | null>
  },
  runner: {
    run: (buttonId: string) => ipcRenderer.invoke(IPC.runnerRun, buttonId) as Promise<RunResult>,
    onEvent: (listener: (event: RunEvent) => void) =>
      subscribe<RunEvent>(EVENTS.runEvent, listener),
    onState: (listener: (event: RunStateEvent) => void) =>
      subscribe<RunStateEvent>(EVENTS.runState, listener)
  },
  logs: {
    read: (buttonId: string) => ipcRenderer.invoke(IPC.logsRead, buttonId) as Promise<LogReadResult | null>,
    clear: (buttonId: string) => ipcRenderer.invoke(IPC.logsClear, buttonId) as Promise<LogClearResult>,
    openFolder: (buttonId: string) => ipcRenderer.invoke(IPC.logsOpenFolder, buttonId) as Promise<void>,
    onAppend: (listener: (event: LogAppendEvent) => void) =>
      subscribe<LogAppendEvent>(EVENTS.logAppend, listener)
  },
  overlay: {
    expand: () => ipcRenderer.invoke(IPC.overlayExpand) as Promise<OverlayLayout>,
    collapse: () => ipcRenderer.invoke(IPC.overlayCollapse) as Promise<OverlayLayout>,
    moveBall: (center: OverlayBallResult) =>
      ipcRenderer.invoke(IPC.overlayMoveBall, center) as Promise<OverlayBallResult>,
    commitBall: () => ipcRenderer.invoke(IPC.overlayCommitBall) as Promise<void>,
    resetPosition: () => ipcRenderer.invoke(IPC.overlayResetPosition) as Promise<void>,
    openSettings: () => ipcRenderer.invoke(IPC.overlayOpenSettings) as Promise<void>,
    onDismiss: (listener: () => void) => subscribe<undefined>(EVENTS.overlayDismiss, () => listener()),
    onBallSync: (listener: (layout: OverlayLayout) => void) =>
      subscribe<OverlayLayout>(EVENTS.overlayBallSync, listener)
  }
};

contextBridge.exposeInMainWorld('dock', api);
