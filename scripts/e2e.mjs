/**
 * End-to-end smoke test for FloatDock.
 *
 * Launches the built Electron app (`npm run build` first) in an isolated
 * userData + workspace directory, drives both windows through real user flows,
 * verifies spawned processes, rolling logs, auto-save and persistence, and
 * captures screenshots for documentation.
 */
import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(process.cwd());
const base = await mkdtemp(join(tmpdir(), 'floatdock-e2e-'));
const userData = join(base, 'userdata');
const workspace = join(base, 'workspace');
const shots = process.env.FLOATDOCK_SHOTS ? resolve(process.env.FLOATDOCK_SHOTS) : join(root, 'docs/.tmp/e2e');
const configFile = join(userData, 'config.json');
await mkdir(shots, { recursive: true });
await mkdir(workspace, { recursive: true });

const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
const log = (...args) => console.log('[e2e]', ...args);

async function waitFor(check, { timeout = 10000, interval = 80, message = 'condition' } = {}) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeout) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(interval);
  }
  throw new Error(`Timed out waiting for ${message}${lastError ? ` (last error: ${lastError.message})` : ''}`);
}

async function readConfig() {
  return JSON.parse(await readFile(configFile, 'utf8'));
}

async function readLog(name) {
  try {
    return await readFile(join(workspace, name), 'utf8');
  } catch {
    return '';
  }
}

function ps(script) {
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8', timeout: 30000, windowsHide: true }
  );
  return (result.stdout || '').trim();
}

function psJson(script) {
  const output = ps(script);
  if (!output) return null;
  try {
    return JSON.parse(output);
  } catch {
    return null;
  }
}

const asArray = (value) => (Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]);

async function runApp() {
  const app = await electron.launch({
    args: ['.'],
    cwd: root,
    env: {
      ...process.env,
      FLOATDOCK_USER_DATA: userData,
      FLOATDOCK_WORKSPACE: workspace
    },
    timeout: 60000
  });
  app.process().stderr?.on('data', (chunk) => {
    const text = chunk.toString();
    if (!text.includes('Debugger')) process.stderr.write(`[main] ${text}`);
  });
  const pageErrors = [];
  const attachErrors = (page, label) => {
    page.on('pageerror', (error) => pageErrors.push(`${label}: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(`${label} console: ${message.text()}`);
    });
  };
  const overlay = await app.firstWindow();
  attachErrors(overlay, 'overlay');
  await overlay.waitForSelector('.overlay', { timeout: 15000 });
  return { app, overlay, pageErrors, attachErrors };
}

async function overlayBounds(app) {
  return app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((candidate) =>
      candidate.webContents.getURL().includes('overlay.html')
    );
    if (!window) return null;
    return { bounds: window.getBounds(), visible: window.isVisible(), top: window.isAlwaysOnTop() };
  });
}

async function overlayTheme(overlay) {
  const className = (await overlay.locator('.overlay').getAttribute('class')) || '';
  return className.split(/\s+/).find((entry) => entry.startsWith('theme-'))?.replace('theme-', '');
}

async function overlayPhase(overlay) {
  return overlay.locator('.overlay').getAttribute('data-phase');
}

async function expandOverlay(overlay) {
  // A newly opened foreground window can blur the overlay and start its
  // auto-collapse animation; wait until it has settled before clicking.
  await waitFor(async () => !['expanding', 'collapsing'].includes(await overlayPhase(overlay)), {
    timeout: 5000,
    message: 'overlay to settle before expanding'
  });
  if ((await overlayPhase(overlay)) === 'collapsed') {
    await overlay.click('.ball');
  }
  await waitFor(async () => (await overlayPhase(overlay)) === 'expanded', { message: 'overlay expanded' });
  await delay(550);
}

async function collapseOverlay(overlay) {
  await waitFor(async () => !['expanding', 'collapsing'].includes(await overlayPhase(overlay)), {
    timeout: 5000,
    message: 'overlay to settle before collapsing'
  });
  if ((await overlayPhase(overlay)) !== 'expanded') return;
  await overlay.click('.ball');
  await waitFor(async () => (await overlayPhase(overlay)) === 'collapsed', { message: 'overlay collapsed' });
  await delay(120);
}

async function navigate(settings, label, heading) {
  await settings.locator('.nav-item', { hasText: label }).click();
  await waitFor(async () => (await settings.locator('.page-head h1').innerText()) === heading, {
    message: `page ${heading}`
  });
}

async function waitSaved(settings) {
  await waitFor(async () => (await settings.locator('.save-pill').innerText()).includes('已自动保存'), {
    timeout: 8000,
    message: 'save pill saved'
  });
}

let current = await runApp();
let { app, overlay, pageErrors } = current;
let settings;
const settingsWindowPromise = app.waitForEvent('window');
const report = [];

try {
  log('1. collapsed ball on startup');
  await delay(500);
  let bounds = await overlayBounds(app);
  assert.equal(bounds.bounds.width, 140);
  assert.equal(bounds.bounds.height, 140);
  assert.equal(bounds.visible, true);
  assert.equal(bounds.top, true);
  assert.equal(await overlayPhase(overlay), 'collapsed');
  await overlay.screenshot({ path: join(shots, 'overlay-collapsed.png'), omitBackground: true });

  log('2. click ball -> expands toward the screen centre');
  await overlay.evaluate(() => {
    const frames = [];
    window.__expandFrames = frames;
    let active = true;
    window.__stopExpandSampler = () => {
      active = false;
    };
    const tick = () => {
      if (!active) return;
      const ball = document.querySelector('.ball');
      const overlayEl = document.querySelector('.overlay');
      if (ball && overlayEl) {
        const rect = ball.getBoundingClientRect();
        frames.push({
          w: window.innerWidth,
          h: window.innerHeight,
          cx: rect.left + rect.width / 2,
          cy: rect.top + rect.height / 2,
          phase: overlayEl.getAttribute('data-phase')
        });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await overlay.click('.ball');
  await waitFor(async () => (await overlayPhase(overlay)) === 'expanded', { message: 'expanded' });
  await delay(700);
  const staleFrames = await overlay.evaluate(() => {
    window.__stopExpandSampler?.();
    return (window.__expandFrames || []).filter((frame) => frame.w >= 300 && frame.cx < 250 && frame.cy < 250);
  });
  assert.equal(staleFrames.length, 0, `ball flashed at top-left while expanding: ${JSON.stringify(staleFrames.slice(0, 3))}`);
  bounds = await overlayBounds(app);
  assert.equal(bounds.bounds.width, 460);
  assert.equal(bounds.bounds.height, 432);
  const tileNames = await overlay.locator('.tile__name').allInnerTexts();
  assert.deepEqual(tileNames, ['系统信息', '记事本', '文件', '下载']);
  assert.equal(await overlay.locator('.tile').count(), 4);
  assert.equal(await overlay.locator('.dock-settings').count(), 0);
  assert.equal(await overlayTheme(overlay), 'neu');
  assert.equal(await overlay.locator('.overlay').getAttribute('data-ball-shape'), 'circle');
  await overlay.screenshot({ path: join(shots, 'overlay-open-neu.png'), omitBackground: true });

  log('2b. default GUI buttons open visible Notepad and File Explorer windows');
  {
    let openedNotepadPid = 0;
    let openedExplorerHwnd = 0;
    const workspaceTag = workspace.split(/[\\/]/).pop();
    try {
      const notepadBefore = asArray(
        psJson(`@(Get-Process notepad -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress`)
      ).map(Number);
      await expandOverlay(overlay);
      await overlay.locator('.tile').nth(1).click(); // 记事本
      const notepadLog = await waitFor(
        async () => {
          const text = await readLog('记事本.log');
          return text.includes('[START] 记事本') && text.includes('window:  visible') ? text : '';
        },
        { timeout: 8000, message: 'Notepad launch log' }
      );
      assert.match(notepadLog, /command: notepad\.exe/);
      openedNotepadPid = await waitFor(
        async () => {
          const pids = asArray(
            psJson(
              `@(Get-Process notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Id -notin @(${notepadBefore.join(',') || '0'}) } | Select-Object -First 1 -ExpandProperty Id) | ConvertTo-Json -Compress`
            )
          ).map(Number);
          return Number.isFinite(pids[0]) && pids[0] > 0 ? pids[0] : 0;
        },
        { timeout: 7000, message: 'visible Notepad window' }
      );
      assert.ok(openedNotepadPid > 0);
      report.push('记事本 button opens a real, visible Notepad window (windowsHide=false in auto mode)');

      const explorerBefore = asArray(
        psJson(
          `$sh = New-Object -ComObject Shell.Application; @($sh.Windows() | ForEach-Object { try { [int64]$_.HWND } catch {} }) | ConvertTo-Json -Compress`
        )
      ).map(Number);
      await delay(500);
      await expandOverlay(overlay);
      await overlay.locator('.tile').nth(2).click(); // 文件
      const explorerWindow = await waitFor(
        async () => {
          const data = psJson(
            `$sh = New-Object -ComObject Shell.Application; $w = $sh.Windows() | Where-Object { try { $_.LocationURL -like '*${workspaceTag}*' -and [int64]$_.HWND -notin @(${explorerBefore.join(',') || '0'}) } catch { $false } } | Select-Object -First 1; ` +
              `if ($w) { [pscustomobject]@{ hwnd=[int64]$w.HWND; visible=[bool]$w.Visible; url=[string]$w.LocationURL } | ConvertTo-Json -Compress }`
          );
          return data && data.visible === true && String(data.url).includes(workspaceTag) ? data : null;
        },
        { timeout: 8000, message: 'visible File Explorer window' }
      );
      openedExplorerHwnd = Number(explorerWindow.hwnd);
      assert.equal(explorerWindow.visible, true);
      const explorerLog = await waitFor(
        async () => {
          const text = await readLog('文件.log');
          return text.includes('[START] 文件') && text.includes('[EXIT]') && text.includes('window:  visible') ? text : '';
        },
        { timeout: 6000, message: 'Explorer launch log' }
      );
      assert.match(explorerLog, /command: explorer\.exe/);
      report.push('文件 button opens a real, visible File Explorer window (windowsHide=false in auto mode)');
    } finally {
      if (openedNotepadPid > 0) ps(`Stop-Process -Id ${openedNotepadPid} -Force -ErrorAction SilentlyContinue`);
      if (openedExplorerHwnd > 0) {
        ps(
          `$sh = New-Object -ComObject Shell.Application; $sh.Windows() | ForEach-Object { try { if ([int64]$_.HWND -eq ${openedExplorerHwnd}) { $_.Quit() } } catch {} }`
        );
      }
      await delay(500);
    }
  }

  log('3. run default PowerShell button and capture its log');
  await expandOverlay(overlay);
  await overlay.locator('.tile').first().click();
  await waitFor(async () => (await overlay.locator('.toast').innerText()).includes('已启动'), {
    timeout: 6000,
    message: 'started toast'
  });
  await overlay.screenshot({ path: join(shots, 'overlay-open-neu-toast.png'), omitBackground: true });
  const psLog = await waitFor(
    async () => {
      const text = await readLog('系统信息.log');
      return text.includes('[EXIT]') && text.includes('FloatDock 系统信息') ? text : '';
    },
    { timeout: 25000, message: 'PowerShell log to finish' }
  );
  assert.match(psLog, /\[START\] 系统信息/);
  assert.match(psLog, /\[EXIT\] code=0/);
  assert.match(psLog, /FloatDock 系统信息/);
  assert.match(psLog, /记录时间: \d{4}-\d{2}-\d{2}/);
  assert.equal(await overlay.locator('.tile.is-running').count(), 0);
  await waitFor(async () => {
    const toasts = await overlay.locator('.toast').allInnerTexts().catch(() => []);
    return toasts.some((text) => text.includes('「系统信息」已完成'));
  }, { timeout: 5000, message: 'script completion toast on expanded overlay' });
  report.push('default PowerShell script finished and showed a 「系统信息」已完成 toast');

  log('4. right-click on ball opens settings; overlay collapses');
  await overlay.click('.ball', { button: 'right' });
  settings = await settingsWindowPromise;
  current.attachErrors(settings, 'settings');
  await settings.waitForLoadState('domcontentloaded');
  await settings.waitForSelector('.settings-root', { timeout: 15000 });
  await waitFor(async () => (await overlayPhase(overlay)) === 'collapsed', { message: 'overlay collapsed after opening settings' });
  await delay(700);
  const settingsBounds = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((candidate) =>
      candidate.webContents.getURL().includes('settings.html')
    );
    return window.getSize();
  });
  assert.ok(settingsBounds[0] >= 980 && settingsBounds[1] >= 640);
  assert.equal((await settings.locator('.nav-item').count()), 5);
  assert.equal(await settings.locator('.action-item').count(), 4);
  assert.equal(await settings.locator('.brand-mark svg').count(), 1);
  assert.equal((await settings.locator('.save-pill').innerText()).includes('已自动保存'), true);
  await settings.screenshot({ path: join(shots, 'settings-buttons.png') });
  await settings.locator('.icon-editor').scrollIntoViewIfNeeded();
  await delay(350);
  await settings.screenshot({ path: join(shots, 'settings-buttons-icons.png') });
  await settings.locator('.editor__scroll').evaluate((el) => el.scrollTo({ top: 0 }));
  await delay(200);
  report.push('settings window opened by right-clicking the ball');

  log('5. logs page shows the real run output and rolling metadata');
  await navigate(settings, '运行日志', '运行日志');
  await settings.waitForSelector('.console__pre', { timeout: 10000 });
  await waitFor(async () => (await settings.locator('.console__pre').innerText()).includes('FloatDock 系统信息'), {
    message: 'log content in viewer'
  });
  const viewerText = await settings.locator('.console__pre').innerText();
  assert.match(viewerText, /\[START\] 系统信息/);
  assert.match(viewerText, /\[EXIT\] code=0/);
  const metaText = await settings.locator('.console__meta').innerText();
  assert.match(metaText, /滚动写入/);
  assert.match(metaText, /历史 \d+ \/ 3 份/);
  assert.equal(await settings.locator('.chip-btn.is-on').count(), 1);
  await settings.screenshot({ path: join(shots, 'settings-logs.png') });
  report.push('log viewer displays captured stdout/stderr and metadata');

  log('6. theme switching updates and persists');
  await navigate(settings, '外观风格', '外观风格');
  assert.equal(await settings.locator('.theme-card').count(), 3);
  assert.deepEqual(await settings.locator('.theme-card h3').allInnerTexts(), ['新拟态', '瑞士极简', '粗野主义']);
  assert.equal(await settings.locator('.logo-option').count(), 2);
  assert.deepEqual(await settings.locator('.logo-option strong').allInnerTexts(), ['轨道', '圆角轨道']);
  assert.equal(await settings.locator('.shape-option').count(), 2);
  assert.equal(await settings.locator('#dock-size').inputValue(), '68');
  // Logo + shape preferences apply live to the overlay and theme previews.
  await settings.locator('.logo-option', { hasText: '圆角轨道' }).click();
  await waitFor(async () => (await readConfig()).logo === 'squircle', { message: 'logo squircle saved' });
  await waitSaved(settings);
  await settings.locator('.shape-option', { hasText: '圆角矩形' }).click();
  await waitFor(async () => {
    const current = await readConfig();
    return current.logo === 'squircle' && current.ballShape === 'rounded';
  }, { message: 'ball shape rounded saved' });
  await waitSaved(settings);
  assert.equal(await overlay.locator('.overlay').getAttribute('data-ball-shape'), 'rounded');
  assert.equal(await overlay.locator('.ball-mark [data-logo="squircle"]').count(), 1);
  // Dock size scales ball + panel together with 1px precision.
  await settings.locator('#dock-size').fill('80');
  await waitFor(async () => (await readConfig()).dockSize === 80, { message: 'dockSize 80 saved' });
  await waitSaved(settings);
  await waitFor(async () => {
    const current = await overlayBounds(app);
    return current && current.bounds.width === 165 && current.bounds.height === 165;
  }, { message: 'overlay resized to 165 for dockSize 80' });
  assert.equal(await overlay.locator('.overlay').getAttribute('data-dock-size'), '80');
  const ballRect = await overlay.locator('.ball').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  assert.ok(Math.abs(ballRect.width - 80) < 1 && Math.abs(ballRect.height - 80) < 1, `ball rendered at ${ballRect.width}x${ballRect.height}`);
  assert.match(await settings.locator('#dock-size-readout').innerText(), /悬浮球 80 px · 展开面板 541 × 508 px/);
  await settings.screenshot({ path: join(shots, 'settings-appearance.png') });
  await expandOverlay(overlay);
  bounds = await overlayBounds(app);
  assert.equal(bounds.bounds.width, 541);
  assert.equal(bounds.bounds.height, 508);
  await overlay.screenshot({ path: join(shots, 'overlay-open-size80.png'), omitBackground: true });
  await collapseOverlay(overlay);
  // ±1px steppers and the reset button work.
  await settings.locator('.stepper-btn[aria-label="减小 1 像素"]').click();
  await waitFor(async () => (await readConfig()).dockSize === 79, { message: 'dockSize 79 saved' });
  await settings.locator('.stepper-btn[aria-label="增大 1 像素"]').click();
  await waitFor(async () => (await readConfig()).dockSize === 80, { message: 'dockSize 80 again' });
  await settings.locator('.size-control .btn', { hasText: '重置' }).click();
  await waitFor(async () => (await readConfig()).dockSize === 68, { message: 'dockSize reset to 68' });
  await waitSaved(settings);
  await waitFor(async () => {
    const current = await overlayBounds(app);
    return current && current.bounds.width === 140 && current.bounds.height === 140;
  }, { message: 'overlay back to 140 after size reset' });
  assert.equal(await settings.locator('#dock-size').inputValue(), '68');
  // Restore the default logo / shape for the remaining checks.
  await settings.locator('.logo-option', { hasText: '轨道' }).first().click();
  await waitFor(async () => (await readConfig()).logo === 'orbit', { message: 'logo orbit saved' });
  await settings.locator('.shape-option', { hasText: '圆形' }).click();
  await waitFor(async () => {
    const current = await readConfig();
    return current.logo === 'orbit' && current.ballShape === 'circle';
  }, { message: 'ball shape circle saved' });
  await waitSaved(settings);
  assert.equal(await overlay.locator('.overlay').getAttribute('data-ball-shape'), 'circle');
  assert.equal(await overlay.locator('.ball-mark [data-logo="orbit"]').count(), 1);
  for (const [id, name] of [
    ['swiss', '瑞士极简'],
    ['brutal', '粗野主义']
  ]) {
    await settings.locator('.theme-card', { hasText: name }).click();
    await waitFor(async () => (await readConfig()).theme === id, { message: `theme ${id} saved` });
    await waitFor(async () => (await overlayTheme(overlay)) === id, { message: `overlay theme ${id}` });
    await waitSaved(settings);
    const selected = await settings.locator('.theme-card.is-selected h3').innerText();
    assert.equal(selected, name);
    await expandOverlay(overlay);
    assert.equal(await overlay.locator('.tile').count(), 4);
    if (['neu', 'swiss', 'brutal'].includes(id)) {
      await overlay.screenshot({ path: join(shots, `overlay-open-${id}.png`), omitBackground: true });
    }
    await collapseOverlay(overlay);
    log(`   theme ${id} ok`);
  }
  await settings.locator('.theme-card', { hasText: '新拟态' }).click();
  await waitFor(async () => (await overlayTheme(overlay)) === 'neu', { message: 'overlay back to neu' });
  await waitSaved(settings);
  report.push('all three themes switch live and persist');
  report.push('two selectable Logos (orbit / squircle) and circle / rounded shapes sync to overlay and previews');
  report.push('Dock size adjusts in 1px steps (80px => 165px ball window / 541×508 panel) and resets to 68px');

  log('7. create a button with a generated letter icon, args list and validation');
  await navigate(settings, '按钮配置', '按钮配置');
  await settings.locator('.add-button').click();
  await waitFor(async () => (await settings.locator('.title-input').inputValue()) === '新按钮', { message: 'new button selected' });
  await waitFor(async () => (await settings.locator('.save-pill').innerText()).includes('待完善'), { message: 'invalid pill' });
  assert.match(await settings.locator('.editor__errors').innerText(), /程序或命令/);
  assert.equal(await settings.locator('.arg-row').count(), 0);

  await settings.locator('.icon-tabs button', { hasText: '文字生成' }).click();
  await waitFor(async () => (await settings.locator('#button-letters').count()) === 1, { message: 'glyph panel' });
  assert.equal(await settings.locator('#button-letters').inputValue(), '新按');
  assert.equal(await settings.locator('.letters-panel__preview .letter-mark').getAttribute('aria-label'), '文字图案 新按');
  await settings.locator('#button-letters').fill('zz');
  assert.equal(await settings.locator('#button-letters').inputValue(), 'ZZ');
  assert.equal(await settings.locator('.letters-panel__preview .letter-mark').getAttribute('aria-label'), '文字图案 ZZ');
  const beforeStyle = await settings.locator('.style-count').innerText();
  await settings.locator('.letters-panel .btn', { hasText: '换一种构图' }).click();
  const afterStyle = await settings.locator('.style-count').innerText();
  assert.notEqual(beforeStyle, afterStyle);
  // Random procedural composition: unbounded style index with constrained layout/palette.
  await settings.locator('.letters-panel .btn', { hasText: '随机' }).click();
  await waitFor(async () => (await settings.locator('.letters-panel__preview .letter-mark.lm-random').count()) === 1, {
    message: 'procedural glyph rendered'
  });
  const randomStyle = Number(await settings.locator('.letters-panel__preview .letter-mark').getAttribute('data-style'));
  assert.ok(Number.isFinite(randomStyle) && randomStyle >= 6, `random style ${randomStyle}`);
  assert.match(await settings.locator('.style-count').innerText(), /随机构图 #\d+/);
  assert.equal(await settings.locator('.style-badge').count(), 1);
  // The next composition after a procedural one is another procedural style (procedural + 1).
  await settings.locator('.letters-panel .btn', { hasText: '换一种构图' }).click();
  const nextStyle = Number(await settings.locator('.letters-panel__preview .letter-mark').getAttribute('data-style'));
  assert.equal(nextStyle, randomStyle + 1);
  // 4 English letters are accepted.
  await settings.locator('#button-letters').fill('ab12cd');
  assert.equal(await settings.locator('#button-letters').inputValue(), 'ABCD');
  assert.equal(await settings.locator('.letters-panel__preview .letter-mark').getAttribute('aria-label'), '文字图案 ABCD');
  assert.equal(await settings.locator('.letters-panel .field-error').count(), 0);
  // 1–2 Chinese characters are accepted; a third is truncated.
  await settings.locator('#button-letters').fill('浮坞设计');
  assert.equal(await settings.locator('#button-letters').inputValue(), '浮坞');
  assert.equal(await settings.locator('.letters-panel__preview .letter-mark').getAttribute('aria-label'), '文字图案 浮坞');
  assert.equal(await settings.locator('.letters-panel .field-error').count(), 0);
  await settings.locator('.letters-panel .btn', { hasText: '随机' }).click();
  await waitFor(async () => (await settings.locator('.letters-panel__preview .letter-mark.lm-random').count()) === 1, {
    message: 'procedural Chinese glyph rendered'
  });
  await settings.locator('.icon-editor').scrollIntoViewIfNeeded();
  await delay(300);
  await settings.screenshot({ path: join(shots, 'settings-buttons-random.png') });
  await settings.locator('#button-letters').fill('1'); // no letters / Han left → invalid until fixed
  assert.match(await settings.locator('.field-error').innerText(), /1–4 个英文字母/);
  await settings.locator('#button-letters').fill('lg');

  const streamCode =
    "let i=0;console.log('流式输出开始');const t=setInterval(()=>{console.log('stream line '+(++i));if(i>=4){clearInterval(t);}},220);";
  await settings.locator('#button-name').fill('流式输出');
  await settings.locator('#button-program').fill('node');
  await settings.locator('.arg-add').click();
  await settings.locator('.arg-add').click();
  await settings.locator('.arg-row input').nth(0).fill('-e');
  await settings.locator('.arg-row input').nth(1).fill(streamCode);
  await waitFor(async () => (await readConfig()).buttons.length === 5, { message: '5th button saved' });
  await waitSaved(settings);
  let cfg = await readConfig();
  let created = cfg.buttons[4];
  assert.equal(created.name, '流式输出');
  assert.equal(created.program, 'node');
  assert.deepEqual(created.args, ['-e', streamCode]);
  assert.equal(created.cwd, workspace);
  assert.equal(created.logDir, '');
  assert.equal(created.icon.type, 'letters');
  assert.equal(created.icon.letters, 'LG');
  assert.ok(created.icon.style >= 0 && created.icon.style <= 5);
  assert.equal(created.logEnabled, true);
  assert.equal(created.logMaxMB, 5);
  // Per-button log size is configurable (1–100 MB).
  await settings.locator('#button-logmax').fill('10');
  await waitFor(async () => (await readConfig()).buttons[4].logMaxMB === 10, { message: 'logMaxMB 10 saved' });
  await waitSaved(settings);
  assert.match(await settings.locator('.log-note').innerText(), /单文件上限 10\.00 MB/);
  assert.equal(await settings.locator('.action-item').count(), 5);
  await expandOverlay(overlay);
  assert.equal(await overlay.locator('.tile').count(), 5);
  const fifthIcon = overlay.locator('.tile').nth(4).locator('.letter-mark');
  assert.equal(await fifthIcon.getAttribute('aria-label'), '文字图案 LG');
  await overlay.screenshot({ path: join(shots, 'overlay-open-letters.png'), omitBackground: true });
  await collapseOverlay(overlay);
  await settings.locator('.icon-editor').scrollIntoViewIfNeeded();
  await delay(350);
  await settings.screenshot({ path: join(shots, 'settings-buttons-letters.png') });

  // duplicate name is rejected before saving
  await settings.locator('#button-name').fill('系统信息');
  await waitFor(async () => (await settings.locator('.save-pill').innerText()).includes('待完善'), { message: 'duplicate invalid' });
  assert.match(await settings.locator('.editor__errors').innerText(), /不能与其他按钮重复/);
  assert.equal((await readConfig()).buttons[4].name, '流式输出');
  await settings.locator('#button-name').fill('流式输出');
  await waitSaved(settings);
  report.push('button editor: args, generated LG emblem, validation, auto-save, overlay sync');

  log('8. live-tailing logs and streaming process');
  await navigate(settings, '运行日志', '运行日志');
  await settings.locator('.log-item', { hasText: '流式输出' }).click();
  await waitFor(async () => (await settings.locator('.console__name').innerText()).includes('流式输出.log'), {
    message: 'stream log selected'
  });
  assert.match(await settings.locator('.console__empty').innerText(), /还没有执行日志/);
  // run once from the empty state
  await settings.locator('.console__empty .btn', { hasText: '立即运行一次' }).click();
  await waitFor(async () => (await settings.locator('.console__pre').count()) === 1, { message: 'live pre appears' });
  const firstLive = await waitFor(
    async () => {
      const text = await settings.locator('.console__pre').innerText();
      return text.includes('流式输出开始') ? text : '';
    },
    { timeout: 6000, message: 'first live chunk' }
  );
  assert.ok(!firstLive.includes('[EXIT]'), 'first live chunk should arrive before process exit');
  assert.ok((await settings.locator('.console__live').count()) === 1, 'running badge visible');
  const finalLive = await waitFor(
    async () => {
      const text = await settings.locator('.console__pre').innerText();
      return text.includes('[EXIT] code=0') && text.includes('stream line 4') ? text : '';
    },
    { timeout: 8000, message: 'stream process exit' }
  );
  assert.match(finalLive, /\[START\] 流式输出/);
  for (let line = 1; line <= 4; line += 1) assert.match(finalLive, new RegExp(`stream line ${line}`));
  assert.equal(await settings.locator('.console__live').count(), 0);
  // The overlay is collapsed after the earlier step: completion appears as the compact pill above the ball,
  // and the settings window shows its own completion toast.
  await waitFor(async () => {
    const pill = overlay.locator('.toast--ball');
    if ((await pill.count()) === 0) return false;
    const text = await pill.innerText();
    return text.includes('已完成') && text.includes('流式输出');
  }, { timeout: 4000, message: 'collapsed completion pill above the ball' });
  await waitFor(async () => {
    const texts = await settings.locator('.settings-toast').allInnerTexts().catch(() => []);
    return texts.some((text) => text.includes('「流式输出」已完成'));
  }, { timeout: 4000, message: 'settings completion toast for script task' });
  await settings.screenshot({ path: join(shots, 'settings-logs-stream.png') });

  // clear everything through the confirm dialog
  await settings.locator('.chip-btn', { hasText: '清空' }).click();
  await settings.locator('.modal .btn--danger', { hasText: '清空日志' }).click();
  await waitFor(async () => (await settings.locator('.console__empty').count()) === 1, { message: 'empty log state after clear' });
  assert.match(await settings.locator('.console__empty').innerText(), /还没有执行日志/);
  assert.equal(await readLog('流式输出.log'), '');
  assert.equal(existsSync(join(workspace, '流式输出.log.1')), false);
  report.push('log viewer live-tails stdout, shows running state, exit footer, and clears files');
  report.push('script completion shows 「已完成」 toast on expanded overlay, collapsed ball pill and settings window');

  log('8b. logging can be disabled per button; the program still runs without writing a log');
  await navigate(settings, '按钮配置', '按钮配置');
  await settings.locator('.action-item', { hasText: '流式输出' }).click();
  await settings.locator('.log-config .switch').click();
  await waitFor(async () => (await readConfig()).buttons[4].logEnabled === false, { message: 'logEnabled false saved' });
  await waitSaved(settings);
  assert.match(await settings.locator('.log-note--off').innerText(), /日志已关闭/);
  assert.equal(await settings.locator('#button-logdir').isDisabled(), true);
  await settings.locator('.editor__tools .btn--dark').click();
  await delay(1800);
  assert.equal(existsSync(join(workspace, '流式输出.log')), false);
  assert.equal(await readLog('流式输出.log'), '');
  await navigate(settings, '运行日志', '运行日志');
  await settings.locator('.log-item', { hasText: '流式输出' }).click();
  await waitFor(async () => (await settings.locator('.console__empty').innerText()).includes('此按钮已关闭日志'), {
    message: 'disabled log empty state'
  });
  assert.match(await settings.locator('.meta-chips').innerText(), /日志已关闭/);
  report.push('per-button log toggle and 1–100 MB max size work (program runs without a log when disabled)');
  report.push('glyph generator supports 1–4 letters / 1–2 Chinese chars, random procedural styles and sequential reroll');

  log('9. delete the test button via confirm dialog');
  await navigate(settings, '按钮配置', '按钮配置');
  await settings.locator('.action-item', { hasText: '流式输出' }).click();
  await settings.locator('.icon-btn--danger').click();
  await settings.locator('.modal .btn--danger', { hasText: '删除按钮' }).click();
  await waitFor(async () => (await readConfig()).buttons.length === 4, { message: 'button deleted' });
  await waitSaved(settings);
  assert.equal(await settings.locator('.action-item').count(), 4);
  await expandOverlay(overlay);
  assert.equal(await overlay.locator('.tile').count(), 4);
  await collapseOverlay(overlay);
  report.push('deleting a button updates config and the overlay');

  log('10. general preferences, position reset and restore defaults');
  await navigate(settings, '通用设置', '通用设置');
  await settings.screenshot({ path: join(shots, 'settings-general.png') });
  // autoCollapse toggle
  const switches = settings.locator('.switch');
  await switches.nth(1).click();
  await waitFor(async () => (await readConfig()).preferences.autoCollapse === false, { message: 'autoCollapse off' });
  await waitSaved(settings);
  await switches.nth(1).click();
  await waitFor(async () => (await readConfig()).preferences.autoCollapse === true, { message: 'autoCollapse on' });
  await waitSaved(settings);
  // launchAtLogin toggle (test env never touches the real registry)
  await switches.nth(0).click();
  await waitFor(async () => (await readConfig()).preferences.launchAtLogin === true, { message: 'launchAtLogin on' });
  await waitSaved(settings);
  await switches.nth(0).click();
  await waitFor(async () => (await readConfig()).preferences.launchAtLogin === false, { message: 'launchAtLogin off' });
  await waitSaved(settings);
  // reset position
  await settings.locator('.setting-row .btn', { hasText: '重置位置' }).click();
  await waitFor(async () => {
    const currentConfig = await readConfig();
    return currentConfig.ball && typeof currentConfig.ball.x === 'number';
  }, { message: 'ball position persisted' });
  bounds = await overlayBounds(app);
  assert.equal(bounds.bounds.width, 140);
  assert.equal(bounds.bounds.height, 140);
  await waitFor(async () => (await settings.locator('.settings-toast').innerText()).includes('移回主屏幕右下角'), {
    message: 'position reset toast'
  });
  // restore defaults
  await settings.locator('.danger-row .btn', { hasText: '恢复默认' }).click();
  await settings.locator('.modal .btn--danger', { hasText: '恢复默认配置' }).click();
  await waitFor(async () => {
    const currentConfig = await readConfig();
    return (
      currentConfig.buttons.length === 4 &&
      currentConfig.theme === 'neu' &&
      currentConfig.logo === 'orbit' &&
      currentConfig.ballShape === 'circle' &&
      currentConfig.dockSize === 68 &&
      currentConfig.buttons[0].name === '系统信息' &&
      currentConfig.buttons[0].logEnabled === true &&
      currentConfig.buttons[0].logMaxMB === 5
    );
  }, { message: 'defaults restored' });
  await waitFor(async () => (await overlayTheme(overlay)) === 'neu', { message: 'overlay back to neu after reset' });
  await waitFor(async () => (await overlay.locator('.overlay').getAttribute('data-ball-shape')) === 'circle', {
    message: 'overlay shape back to circle after reset'
  });
  await delay(500);
  await expandOverlay(overlay);
  assert.equal(await overlay.locator('.dock-settings').count(), 0);
  assert.equal(await overlay.locator('.ball-mark [data-logo="orbit"]').count(), 1);
  assert.deepEqual(await overlay.locator('.tile__name').allInnerTexts(), ['系统信息', '记事本', '文件', '下载']);
  await collapseOverlay(overlay);
  await settings.screenshot({ path: join(shots, 'settings-general-after-reset.png') });
  report.push('preferences toggle, position reset, restore defaults');

  log('10b. help page collects the documentation removed from settings pages');
  await navigate(settings, '帮助', '帮助');
  assert.equal(await settings.locator('.help-card').count(), 6);
  assert.match(await settings.locator('.help-page').innerText(), /Dock 尺寸/);
  assert.match(await settings.locator('.help-page').innerText(), /对比度不低于 4\.5:1/);
  await settings.screenshot({ path: join(shots, 'settings-help.png') });
  report.push('dedicated Help page documents shortcuts, buttons, logs, glyphs, appearance and data');

  log('11. persistence across relaunch');
  await navigate(settings, '外观风格', '外观风格');
  await settings.locator('.theme-card', { hasText: '瑞士极简' }).click();
  await waitFor(async () => (await readConfig()).theme === 'swiss', { message: 'swiss saved before relaunch' });
  await waitSaved(settings);
  // Type a change and close immediately: the beforeunload flush must persist it
  // even though the 340 ms auto-save debounce has not fired yet.
  await navigate(settings, '按钮配置', '按钮配置');
  await settings.locator('.action-item').first().click();
  await settings.locator('#button-name').fill('系统信息 Pro');
  await delay(60);
  assert.equal((await readConfig()).buttons[0].name, '系统信息', 'debounce should not have fired yet');
  assert.deepEqual(pageErrors, [], `renderer errors: ${pageErrors.join('; ')}`);
  await app.close();
  await delay(700);
  assert.equal((await readConfig()).buttons[0].name, '系统信息 Pro', 'beforeunload flush should save pending edits');

  current = await runApp();
  ({ app, overlay, pageErrors } = current);
  await delay(700);
  assert.equal(await overlayTheme(overlay), 'swiss');
  bounds = await overlayBounds(app);
  assert.equal(bounds.bounds.width, 140);
  assert.equal(bounds.bounds.height, 140);
  cfg = await readConfig();
  assert.equal(cfg.theme, 'swiss');
  assert.equal(cfg.buttons.length, 4);
  assert.equal(cfg.buttons[0].name, '系统信息 Pro');
  await expandOverlay(overlay);
  assert.equal(await overlay.locator('.tile').count(), 4);
  assert.deepEqual((await overlay.locator('.tile__name').allInnerTexts())[0], '系统信息 Pro');
  await overlay.screenshot({ path: join(shots, 'overlay-open-swiss-relaunch.png'), omitBackground: true });
  await collapseOverlay(overlay);
  assert.deepEqual(pageErrors, [], `renderer errors after relaunch: ${pageErrors.join('; ')}`);
  report.push('theme, configuration and pending edits survive a relaunch');

  log('ALL PASSED');
  for (const item of report) log(` ✓ ${item}`);
} catch (error) {
  console.error('[e2e] FAILED:', error);
  try {
    if (settings && !settings.isClosed()) {
      await settings.screenshot({ path: join(shots, 'failure-settings.png') }).catch(() => {});
      await settings.locator('.page-body').screenshot({ path: join(shots, 'failure-page.png') }).catch(() => {});
    }
    if (overlay && !overlay.isClosed()) {
      await overlay.screenshot({ path: join(shots, 'failure-overlay.png'), omitBackground: true }).catch(() => {});
    }
  } catch {
    // ignore diagnostic failures
  }
  process.exitCode = 1;
} finally {
  if (app) await app.close().catch(() => {});
  if (!process.env.FLOATDOCK_KEEP_TMP) {
    await rm(base, { recursive: true, force: true }).catch(() => {});
  } else {
    log('kept temp dir:', base);
  }
}
