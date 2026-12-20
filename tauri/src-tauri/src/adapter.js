/*
 * FloatDock Tauri adapter.
 *
 * The React UI (shared with the Electron build) only knows the `window.dock`
 * contract injected by Electron's preload. This script is injected as a Tauri
 * initialization script and implements the same contract on top of Rust
 * commands and events, so every screen and style is reused unchanged.
 */
(function () {
  'use strict';

  function tauri() {
    var api = window.__TAURI__;
    if (!api) throw new Error('Tauri API is not available');
    return api;
  }

  function invoke(command, args) {
    return tauri().core.invoke(command, args || {});
  }

  function subscribe(eventName, listener) {
    var disposed = false;
    var unlisten = null;
    tauri()
      .event.listen(eventName, function (event) {
        try {
          listener(event.payload);
        } catch (error) {
          console.error('[dock] event handler failed', eventName, error);
        }
      })
      .then(function (fn) {
        if (disposed) {
          try {
            fn();
          } catch (_) {
            /* ignore */
          }
        } else {
          unlisten = fn;
        }
      })
      .catch(function (error) {
        console.error('[dock] failed to subscribe', eventName, error);
      });
    return function () {
      disposed = true;
      if (unlisten) {
        try {
          unlisten();
        } catch (_) {
          /* ignore */
        }
        unlisten = null;
      }
    };
  }

  var dock = {
    config: {
      get: function () {
        return invoke('config_get');
      },
      save: function (payload) {
        return invoke('config_save', { payload: payload });
      },
      // Tauri has no synchronous IPC. The debounce already flushes within
      // 340 ms; starting the save here is the best effort possible while the
      // webview is closing (the Rust process stays alive in the tray).
      saveSync: function (payload) {
        try {
          invoke('config_save', { payload: payload }).catch(function () {});
          return true;
        } catch (_) {
          return false;
        }
      },
      reset: function () {
        return invoke('config_reset');
      },
      onChanged: function (listener) {
        return subscribe('evt:config-changed', listener);
      }
    },
    app: {
      info: function () {
        return invoke('app_info');
      },
      openConfigDir: function () {
        return invoke('app_open_config_dir');
      }
    },
    dialog: {
      pickProgram: function () {
        return invoke('dialog_pick_program');
      },
      pickDirectory: function (defaultPath) {
        return invoke('dialog_pick_directory', { requestedPath: defaultPath || null });
      }
    },
    runner: {
      run: function (buttonId) {
        return invoke('runner_run', { buttonId: buttonId });
      },
      onEvent: function (listener) {
        return subscribe('evt:run-event', listener);
      },
      onState: function (listener) {
        return subscribe('evt:run-state', listener);
      }
    },
    logs: {
      read: function (buttonId) {
        return invoke('logs_read', { buttonId: buttonId });
      },
      clear: function (buttonId) {
        return invoke('logs_clear', { buttonId: buttonId });
      },
      openFolder: function (buttonId) {
        return invoke('logs_open_folder', { buttonId: buttonId });
      },
      onAppend: function (listener) {
        return subscribe('evt:log-append', listener);
      }
    },
    overlay: {
      expand: function () {
        return invoke('overlay_expand');
      },
      collapse: function () {
        return invoke('overlay_collapse');
      },
      moveBall: function (center) {
        return invoke('overlay_move_ball', { x: center.x, y: center.y });
      },
      commitBall: function () {
        return invoke('overlay_commit_ball');
      },
      resetPosition: function () {
        return invoke('overlay_reset_position');
      },
      openSettings: function () {
        return invoke('overlay_open_settings');
      },
      onDismiss: function (listener) {
        return subscribe('evt:overlay-dismiss', function () {
          listener();
        });
      },
      onBallSync: function (listener) {
        return subscribe('evt:overlay-ball-sync', listener);
      }
    }
  };

  window.dock = dock;
})();
