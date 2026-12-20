export const IPC = {
  configGet: 'config:get',
  configSave: 'config:save',
  configSaveSync: 'config:save-sync',
  configReset: 'config:reset',
  appInfo: 'app:info',
  appOpenConfigDir: 'app:open-config-dir',
  dialogPickProgram: 'dialog:pick-program',
  dialogPickDirectory: 'dialog:pick-directory',
  runnerRun: 'runner:run',
  logsRead: 'logs:read',
  logsClear: 'logs:clear',
  logsOpenFolder: 'logs:open-folder',
  overlayExpand: 'overlay:expand',
  overlayCollapse: 'overlay:collapse',
  overlayMoveBall: 'overlay:move-ball',
  overlayCommitBall: 'overlay:commit-ball',
  overlayResetPosition: 'overlay:reset-position',
  overlayOpenSettings: 'overlay:open-settings'
} as const;

export const EVENTS = {
  configChanged: 'evt:config-changed',
  overlayDismiss: 'evt:overlay-dismiss',
  overlayBallSync: 'evt:overlay-ball-sync',
  runEvent: 'evt:run-event',
  runState: 'evt:run-state',
  logAppend: 'evt:log-append'
} as const;
