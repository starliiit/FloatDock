/*
 * Tauri settings window uses native window decorations (real native title bar
 * with minimize / maximize / close), while the shared UI was laid out for
 * Electron's hidden title bar overlay. Remove the extra top spacing so the
 * content sits naturally below the native title bar.
 */
(function () {
  'use strict';

  function apply() {
    if (!/settings\.html$/.test(window.location.pathname)) return;
    var style = document.createElement('style');
    style.setAttribute('data-tauri-titlebar', '');
    style.textContent =
      '.page-head{padding-top:22px !important}' +
      '.titlebar-drag{display:none !important}' +
      '.sidebar{-webkit-app-region:no-drag !important}' +
      '.sidebar__brand{-webkit-app-region:no-drag !important}';
    (document.head || document.documentElement).appendChild(style);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply);
  } else {
    apply();
  }
})();
