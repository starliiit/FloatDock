/**
 * End-to-end test for the Tauri variant.
 *
 * It launches the Rust binary with an isolated data/workspace directory and
 * WebView2 remote debugging enabled, then drives the shared React UI through
 * Chromium CDP. Covers the same flows as the Electron e2e: GUI/console
 * buttons, logs and live tail, themes, editor, generation of letter emblems,
 * clearing logs, preferences, reset defaults and relaunch persistence.
 *
 * Usage: npm run build (root) && cargo build in tauri/src-tauri, then
 *        node scripts/tauri-e2e.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(process.cwd());
const releaseExe = join(root, 'tauri/src-tauri/target/x86_64-pc-windows-gnu/release/floatdock-tauri.exe');
const debugExe = join(root, 'tauri/src-tauri/target/debug/floatdock-tauri.exe');
const exe = process.env.TAURI_EXE
  ? resolve(process.env.TAURI_EXE)
  : existsSync(releaseExe)
    ? releaseExe
    : debugExe;
if (!existsSync(exe)) {
  console.error(`Tauri binary not found: ${exe}. Build tauri/src-tauri first.`);
  process.exit(1);
}

const base = await mkdtemp(join(tmpdir(), 'floatdock-tauri-e2e-'));
const userData = join(base, 'userdata');
const workspace = join(base, 'workspace');
const shots = process.env.FLOATDOCK_SHOTS ? resolve(process.env.FLOATDOCK_SHOTS) : join(root, 'docs/.tmp/tauri-e2e');
const configFile = join(userData, 'config.json');
await mkdir(workspace, { recursive: true });
await mkdir(shots, { recursive: true });

const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
const log = (...args) => console.log('[tauri-e2e]', ...args);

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
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true
  });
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

let launchCounter = 0;
let child = null;
let browser = null;
let context = null;
let overlay = null;
const pageErrors = [];
const trackedPages = new WeakSet();

function track(page, label) {
  if (trackedPages.has(page)) return;
  trackedPages.add(page);
  page.on('pageerror', (error) => pageErrors.push(`${label}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(`${label} console: ${message.text()}`);
  });
}

async function httpJson(url) {
  const response = await fetch(url);
  return response.json();
}

async function launchTauri() {
  launchCounter += 1;
  const port = 9400 + launchCounter;
  const env = {
    ...process.env,
    FLOATDOCK_TEST: '1',
    FLOATDOCK_DATA_DIR: userData,
    FLOATDOCK_WORKSPACE: workspace,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`
  };
  child = spawn(exe, [], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stderr?.on('data', (chunk) => {
    const text = chunk.toString().trim();
    if (text) process.stderr.write(`[tauri] ${text}\n`);
  });
  let targets = [];
  await waitFor(
    async () => {
      targets = await httpJson(`http://127.0.0.1:${port}/json`);
      return targets.some((target) => target.url.includes('overlay.html'));
    },
    { timeout: 25000, message: 'Tauri overlay CDP target' }
  );
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  context = browser.contexts()[0];
  overlay = await waitFor(
    async () => {
      const page = context.pages().find((candidate) => candidate.url().includes('overlay.html'));
      if (page) {
        await page.waitForSelector('.overlay', { timeout: 5000 }).catch(() => {});
      }
      return page && (await page.locator('.overlay').count()) ? page : null;
    },
    { timeout: 15000, message: 'overlay page' }
  );
  track(overlay, 'overlay');
  await delay(700);
}

async function stopTauri() {
  if (browser) {
    await Promise.race([browser.close().catch(() => {}), delay(1500)]);
    browser = null;
    context = null;
    overlay = null;
  }
  if (child && child.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
    child = null;
    await delay(900);
  }
}

async function settingsPage() {
  return context.pages().find((page) => page.url().includes('settings.html')) ?? null;
}

async function overlayPhase() {
  return overlay.locator('.overlay').getAttribute('data-phase');
}

async function overlayTheme() {
  const className = (await overlay.locator('.overlay').getAttribute('class')) || '';
  return className.split(/\s+/).find((entry) => entry.startsWith('theme-'))?.replace('theme-', '');
}

async function expandOverlay() {
  await waitFor(async () => !['expanding', 'collapsing'].includes(await overlayPhase()), {
    timeout: 5000,
    message: 'overlay to settle before expanding'
  });
  if ((await overlayPhase()) === 'collapsed') await overlay.click('.ball');
  await waitFor(async () => (await overlayPhase()) === 'expanded', { message: 'overlay expanded' });
  await delay(550);
}

async function collapseOverlay() {
  await waitFor(async () => !['expanding', 'collapsing'].includes(await overlayPhase()), {
    timeout: 5000,
    message: 'overlay to settle before collapsing'
  });
  if ((await overlayPhase()) !== 'expanded') return;
  await overlay.click('.ball');
  await waitFor(async () => (await overlayPhase()) === 'collapsed', { message: 'overlay collapsed' });
  await delay(150);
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

const report = [];
let settings = null;

try {
  log('1. launch Tauri binary and expand the collapsed ball');
  await launchTauri();
  assert.equal(await overlayPhase(), 'collapsed');
  assert.equal(await overlayTheme(), 'neu');
  let geom = await overlay.evaluate(() => ({
    innerWidth,
    innerHeight,
    screenX,
    screenY,
    focused: document.hasFocus()
  }));
  log(`   collapsed viewport ${geom.innerWidth}x${geom.innerHeight} at ${geom.screenX},${geom.screenY}; focused=${geom.focused}`);
  assert.equal(geom.innerWidth, 140);
  assert.equal(geom.innerHeight, 140);
  await overlay.screenshot({ path: join(shots, 'overlay-collapsed.png'), omitBackground: true });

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
  await waitFor(async () => (await overlayPhase()) === 'expanded', { message: 'expanded' });
  await delay(650);
  const staleFrames = await overlay.evaluate(() => {
    window.__stopExpandSampler?.();
    return (window.__expandFrames || []).filter((frame) => frame.w >= 300 && frame.cx < 250 && frame.cy < 250);
  });
  assert.equal(staleFrames.length, 0, `Tauri ball flashed at top-left while expanding: ${JSON.stringify(staleFrames.slice(0, 3))}`);
  geom = await overlay.evaluate(() => ({
    innerWidth,
    innerHeight,
    screenX,
    screenY,
    ball: (() => {
      const rect = document.querySelector('.ball').getBoundingClientRect();
      return { x: screenX + rect.x + rect.width / 2, y: screenY + rect.y + rect.height / 2 };
    })()
  }));
  log(`   expanded viewport ${geom.innerWidth}x${geom.innerHeight} at ${geom.screenX},${geom.screenY}`);
  assert.equal(geom.innerWidth, 460);
  assert.equal(geom.innerHeight, 432);
  assert.deepEqual(await overlay.locator('.tile__name').allInnerTexts(), ['系统信息', '记事本', '文件', '下载']);
  assert.equal(await overlay.locator('.dock-settings').count(), 0);
  assert.equal(await overlayTheme(), 'neu');
  await overlay.screenshot({ path: join(shots, 'overlay-open-neu.png'), omitBackground: true });

  log('2. GUI buttons open visible Notepad and File Explorer windows');
  {
    let openedNotepadPid = 0;
    let openedExplorerHwnd = 0;
    const workspaceTag = workspace.split(/[\\/]/).pop();
    try {
      const notepadBefore = asArray(
        psJson(`@(Get-Process notepad -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress`)
      ).map(Number);
      await expandOverlay();
      await overlay.locator('.tile').nth(1).click();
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
      report.push('Tauri: 记事本 opens a real visible Notepad window');

      const explorerBefore = asArray(
        psJson(
          `$sh = New-Object -ComObject Shell.Application; @($sh.Windows() | ForEach-Object { try { [int64]$_.HWND } catch {} }) | ConvertTo-Json -Compress`
        )
      ).map(Number);
      await delay(400);
      await expandOverlay();
      await overlay.locator('.tile').nth(2).click();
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
      const explorerLog = await waitFor(
        async () => {
          const text = await readLog('文件.log');
          return text.includes('[START] 文件') && text.includes('[EXIT]') && text.includes('window:  visible') ? text : '';
        },
        { timeout: 6000, message: 'Explorer launch log' }
      );
      assert.match(explorerLog, /command: explorer\.exe/);
      report.push('Tauri: 文件 opens a real visible File Explorer window');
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

  log('3. run PowerShell system-info button and capture its log');
  await expandOverlay();
  await overlay.locator('.tile').first().click();
  const psLog = await waitFor(
    async () => {
      const text = await readLog('系统信息.log');
      return text.includes('[EXIT]') && text.includes('FloatDock 系统信息') ? text : '';
    },
    { timeout: 25000, message: 'PowerShell log to finish' }
  );
  assert.match(psLog, /\[START\] 系统信息/);
  assert.match(psLog, /window:  hidden \(mode=auto\)/);
  assert.match(psLog, /\[EXIT\] code=0/);
  assert.match(psLog, /记录时间: \d{4}-\d{2}-\d{2}/);
  await waitFor(async () => {
    const toasts = await overlay.locator('.toast').allInnerTexts().catch(() => []);
    return toasts.some((text) => text.includes('「系统信息」已完成'));
  }, { timeout: 5000, message: 'Tauri script completion toast on expanded overlay' });
  report.push('Tauri: console script stays hidden, writes its log and shows a 「已完成」 toast');

  log('4. right-click ball opens settings; verify logs, logos, shapes and three themes');
  const settingsPromise = (async () => {
    await overlay.click('.ball', { button: 'right' });
    return waitFor(async () => {
      const page = await settingsPage();
      if (page) {
        track(page, 'settings');
        await page.waitForSelector('.settings-root', { timeout: 3000 }).catch(() => {});
      }
      return page && (await page.locator('.settings-root').count()) ? page : null;
    }, { timeout: 15000, message: 'Tauri settings page' });
  })();
  settings = await settingsPromise;
  await waitFor(async () => (await overlayPhase()) === 'collapsed', { message: 'overlay collapsed after opening settings' });
  await delay(700);
  assert.equal((await settings.locator('.nav-item').count()), 5);
  assert.equal(await settings.locator('.action-item').count(), 4);
  await settings.screenshot({ path: join(shots, 'settings-buttons.png') });
  report.push('Tauri: settings window opens by right-clicking the ball');

  await navigate(settings, '运行日志', '运行日志');
  await settings.waitForSelector('.console__pre', { timeout: 10000 });
  await waitFor(async () => (await settings.locator('.console__pre').innerText()).includes('FloatDock 系统信息'), {
    message: 'log content in Tauri viewer'
  });
  assert.match(await settings.locator('.console__meta').innerText(), /滚动写入/);
  report.push('Tauri: log viewer displays captured output');

  await navigate(settings, '外观风格', '外观风格');
  assert.equal(await settings.locator('.theme-card').count(), 3);
  assert.deepEqual(await settings.locator('.theme-card h3').allInnerTexts(), ['新拟态', '瑞士极简', '粗野主义']);
  assert.equal(await settings.locator('.logo-option').count(), 2);
  assert.deepEqual(await settings.locator('.logo-option strong').allInnerTexts(), ['轨道', '圆角轨道']);
  assert.equal(await settings.locator('.shape-option').count(), 2);
  await settings.locator('.logo-option', { hasText: '圆角轨道' }).click();
  await waitFor(async () => (await readConfig()).logo === 'squircle', { message: 'Tauri logo squircle saved' });
  await waitSaved(settings);
  await settings.locator('.shape-option', { hasText: '圆角矩形' }).click();
  await waitFor(async () => {
    const current = await readConfig();
    return current.logo === 'squircle' && current.ballShape === 'rounded';
  }, { message: 'Tauri rounded shape saved' });
  await waitSaved(settings);
  assert.equal(await overlay.locator('.overlay').getAttribute('data-ball-shape'), 'rounded');
  assert.equal(await overlay.locator('.ball-mark [data-logo="squircle"]').count(), 1);
  // Dock size: 80px => 165px collapsed window, ball rendered at 80px, panel 541×508.
  await settings.locator('#dock-size').fill('80');
  await waitFor(async () => (await readConfig()).dockSize === 80, { message: 'Tauri dockSize 80 saved' });
  await waitSaved(settings);
  await waitFor(async () => {
    const size = await overlay.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    return size.w === 165 && size.h === 165;
  }, { message: 'Tauri overlay resized to 165 for dockSize 80' });
  assert.equal(await overlay.locator('.overlay').getAttribute('data-dock-size'), '80');
  const ballRect = await overlay.locator('.ball').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  assert.ok(Math.abs(ballRect.width - 80) < 1 && Math.abs(ballRect.height - 80) < 1, `Tauri ball rendered at ${ballRect.width}x${ballRect.height}`);
  assert.match(await settings.locator('#dock-size-readout').innerText(), /悬浮球 80 px · 展开面板 541 × 508 px/);
  await settings.screenshot({ path: join(shots, 'settings-appearance.png') });
  await expandOverlay();
  let expandedSize = await overlay.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  assert.equal(expandedSize.w, 541);
  assert.equal(expandedSize.h, 508);
  await collapseOverlay();
  await settings.locator('.size-control .btn', { hasText: '重置' }).click();
  await waitFor(async () => (await readConfig()).dockSize === 68, { message: 'Tauri dockSize reset to 68' });
  await waitSaved(settings);
  await waitFor(async () => {
    const size = await overlay.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    return size.w === 140 && size.h === 140;
  }, { message: 'Tauri overlay back to 140 after size reset' });
  await settings.locator('.logo-option', { hasText: '轨道' }).first().click();
  await waitFor(async () => (await readConfig()).logo === 'orbit', { message: 'Tauri logo orbit saved' });
  await settings.locator('.shape-option', { hasText: '圆形' }).click();
  await waitFor(async () => {
    const current = await readConfig();
    return current.logo === 'orbit' && current.ballShape === 'circle';
  }, { message: 'Tauri circle shape saved' });
  await waitSaved(settings);
  assert.equal(await overlay.locator('.overlay').getAttribute('data-ball-shape'), 'circle');
  for (const [id, name] of [
    ['swiss', '瑞士极简'],
    ['brutal', '粗野主义']
  ]) {
    await settings.locator('.theme-card', { hasText: name }).click();
    await waitFor(async () => (await readConfig()).theme === id, { message: `theme ${id} saved` });
    await waitFor(async () => (await overlayTheme()) === id, { message: `overlay theme ${id}` });
    await waitSaved(settings);
    await expandOverlay();
    await overlay.screenshot({ path: join(shots, `overlay-open-${id}.png`), omitBackground: true });
    await collapseOverlay();
  }
  await settings.locator('.theme-card', { hasText: '新拟态' }).click();
  await waitFor(async () => (await overlayTheme()) === 'neu', { message: 'overlay back to neu' });
  await waitSaved(settings);
  report.push('Tauri: all three themes switch live through native events');
  report.push('Tauri: two logos, ball shapes and 1px Dock size scaling (80px => 165px window / 541×508 panel) sync through serde');

  log('5. create a button with generated letters, run it and live-tail logs');
  await navigate(settings, '按钮配置', '按钮配置');
  await settings.locator('.add-button').click();
  await waitFor(async () => (await settings.locator('.title-input').inputValue()) === '新按钮', { message: 'new button selected' });
  await waitFor(async () => (await settings.locator('.save-pill').innerText()).includes('待完善'), { message: 'invalid pill' });
  await settings.locator('.icon-tabs button', { hasText: '文字生成' }).click();
  await waitFor(async () => (await settings.locator('#button-letters').count()) === 1, { message: 'glyph panel' });
  await settings.locator('#button-letters').fill('zz');
  assert.equal(await settings.locator('#button-letters').inputValue(), 'ZZ');
  await settings.locator('#button-letters').fill('浮坞设计');
  assert.equal(await settings.locator('#button-letters').inputValue(), '浮坞');
  assert.equal(await settings.locator('.letters-panel__preview .letter-mark').getAttribute('aria-label'), '文字图案 浮坞');
  const beforeStyle = await settings.locator('.style-count').innerText();
  await settings.locator('.letters-panel .btn', { hasText: '换一种构图' }).click();
  assert.notEqual(await settings.locator('.style-count').innerText(), beforeStyle);
  await settings.locator('.letters-panel .btn', { hasText: '随机' }).click();
  await waitFor(async () => (await settings.locator('.letters-panel__preview .letter-mark.lm-random').count()) === 1, {
    message: 'Tauri procedural glyph rendered'
  });
  const randomStyle = Number(await settings.locator('.letters-panel__preview .letter-mark').getAttribute('data-style'));
  assert.ok(Number.isFinite(randomStyle) && randomStyle >= 6);
  assert.match(await settings.locator('.style-count').innerText(), /随机构图 #\d+/);
  await settings.locator('.icon-editor').scrollIntoViewIfNeeded();
  await delay(250);
  await settings.screenshot({ path: join(shots, 'settings-buttons-random.png') });
  await settings.locator('#button-letters').fill('vsco');
  assert.equal(await settings.locator('#button-letters').inputValue(), 'VSCO');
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
  const cfg = await readConfig();
  const created = cfg.buttons[4];
  assert.equal(created.name, '流式输出');
  assert.deepEqual(created.args, ['-e', streamCode]);
  assert.deepEqual(created.icon, { type: 'letters', letters: 'LG', style: created.icon.style });
  assert.equal(created.windowMode, 'auto');
  assert.equal(created.logEnabled, true);
  assert.equal(created.logMaxMB, 5);
  await settings.locator('#button-logmax').fill('8');
  await waitFor(async () => (await readConfig()).buttons[4].logMaxMB === 8, { message: 'Tauri logMaxMB 8 saved' });
  await waitSaved(settings);
  await expandOverlay();
  assert.equal(await overlay.locator('.tile').count(), 5);
  assert.equal(await overlay.locator('.dock-settings').count(), 0);
  assert.equal(await overlay.locator('.tile').nth(4).locator('.letter-mark').getAttribute('aria-label'), '文字图案 LG');
  await collapseOverlay();

  await settings.locator('#button-name').fill('系统信息');
  await waitFor(async () => (await settings.locator('.save-pill').innerText()).includes('待完善'), { message: 'duplicate invalid' });
  assert.match(await settings.locator('.editor__errors').innerText(), /不能与其他按钮重复/);
  await settings.locator('#button-name').fill('流式输出');
  await waitSaved(settings);

  await navigate(settings, '运行日志', '运行日志');
  await settings.locator('.log-item', { hasText: '流式输出' }).click();
  await waitFor(async () => (await settings.locator('.console__name').innerText()).includes('流式输出.log'), {
    message: 'stream log selected'
  });
  assert.match(await settings.locator('.console__empty').innerText(), /还没有执行日志/);
  await settings.locator('.console__empty .btn', { hasText: '立即运行一次' }).click();
  const firstLive = await waitFor(
    async () => {
      const text = (await settings.locator('.console__pre').count()) ? await settings.locator('.console__pre').innerText() : '';
      return text.includes('流式输出开始') ? text : '';
    },
    { timeout: 6000, message: 'first live chunk in Tauri' }
  );
  assert.ok(!firstLive.includes('[EXIT]'), 'first live chunk should arrive before exit');
  const finalLive = await waitFor(
    async () => {
      const text = (await settings.locator('.console__pre').count()) ? await settings.locator('.console__pre').innerText() : '';
      return text.includes('[EXIT] code=0') && text.includes('stream line 4') ? text : '';
    },
    { timeout: 8000, message: 'stream process exit' }
  );
  for (let line = 1; line <= 4; line += 1) assert.match(finalLive, new RegExp(`stream line ${line}`));
  await waitFor(async () => {
    const pill = overlay.locator('.toast--ball');
    if ((await pill.count()) === 0) return false;
    const text = await pill.innerText();
    return text.includes('已完成') && text.includes('流式输出');
  }, { timeout: 4000, message: 'Tauri collapsed completion pill above the ball' });
  await waitFor(async () => {
    const texts = await settings.locator('.settings-toast').allInnerTexts().catch(() => []);
    return texts.some((text) => text.includes('「流式输出」已完成'));
  }, { timeout: 4000, message: 'Tauri settings completion toast for script task' });
  report.push('Tauri: live log streaming, running state and exit events work');
  report.push('Tauri: script completion shows 「已完成」 toast on expanded overlay, collapsed ball pill and settings window');

  await settings.locator('.chip-btn', { hasText: '清空' }).click();
  await settings.locator('.modal .btn--danger', { hasText: '清空日志' }).click();
  await waitFor(async () => (await settings.locator('.console__empty').count()) === 1, { message: 'empty log after clear' });
  assert.equal(await readLog('流式输出.log'), '');
  report.push('Tauri: clearing logs removes the files');

  log('5b. disable logging for the button; running it must not create a log');
  await navigate(settings, '按钮配置', '按钮配置');
  await settings.locator('.action-item', { hasText: '流式输出' }).click();
  await settings.locator('.log-config .switch').click();
  await waitFor(async () => (await readConfig()).buttons[4].logEnabled === false, { message: 'Tauri logEnabled false saved' });
  await waitSaved(settings);
  assert.match(await settings.locator('.log-note--off').innerText(), /日志已关闭/);
  await settings.locator('.editor__tools .btn--dark').click();
  await delay(1800);
  assert.equal(existsSync(join(workspace, '流式输出.log')), false);
  assert.equal(await readLog('流式输出.log'), '');
  await navigate(settings, '运行日志', '运行日志');
  await settings.locator('.log-item', { hasText: '流式输出' }).click();
  await waitFor(async () => (await settings.locator('.console__empty').innerText()).includes('此按钮已关闭日志'), {
    message: 'Tauri disabled log empty state'
  });
  report.push('Tauri: per-button logging toggle and max-size setting work');

  await navigate(settings, '按钮配置', '按钮配置');
  await settings.locator('.action-item', { hasText: '流式输出' }).click();
  await settings.locator('.icon-btn--danger').click();
  await settings.locator('.modal .btn--danger', { hasText: '删除按钮' }).click();
  await waitFor(async () => (await readConfig()).buttons.length === 4, { message: 'button deleted' });
  await waitSaved(settings);
  report.push('Tauri: deleting a button updates config and overlay');

  log('6. preferences, reset position, reset config');
  await navigate(settings, '通用设置', '通用设置');
  const switches = settings.locator('.switch');
  await switches.nth(1).click();
  await waitFor(async () => (await readConfig()).preferences.autoCollapse === false, { message: 'autoCollapse off' });
  await waitSaved(settings);
  await switches.nth(1).click();
  await waitFor(async () => (await readConfig()).preferences.autoCollapse === true, { message: 'autoCollapse on' });
  await waitSaved(settings);
  await switches.nth(0).click();
  await waitFor(async () => (await readConfig()).preferences.launchAtLogin === true, { message: 'launchAtLogin on' });
  await waitSaved(settings);
  await switches.nth(0).click();
  await waitFor(async () => (await readConfig()).preferences.launchAtLogin === false, { message: 'launchAtLogin off' });
  await waitSaved(settings);
  await settings.locator('.setting-row .btn', { hasText: '重置位置' }).click();
  await waitFor(async () => {
    const current = await readConfig();
    return current.ball && typeof current.ball.x === 'number';
  }, { message: 'ball position persisted' });
  await waitFor(async () => (await settings.locator('.settings-toast').innerText()).includes('移回主屏幕右下角'), {
    message: 'position reset toast'
  });
  await settings.locator('.danger-row .btn', { hasText: '恢复默认' }).click();
  await settings.locator('.modal .btn--danger', { hasText: '恢复默认配置' }).click();
  await waitFor(async () => {
    const current = await readConfig();
    return (
      current.buttons.length === 4 &&
      current.theme === 'neu' &&
      current.logo === 'orbit' &&
      current.ballShape === 'circle' &&
      current.dockSize === 68 &&
      current.buttons[0].name === '系统信息' &&
      current.buttons[0].logEnabled === true &&
      current.buttons[0].logMaxMB === 5
    );
  }, { message: 'defaults restored' });
  await waitFor(async () => (await overlayTheme()) === 'neu', { message: 'overlay back to neu after reset' });
  await waitFor(async () => (await overlay.locator('.overlay').getAttribute('data-ball-shape')) === 'circle', {
    message: 'overlay shape back to circle after reset'
  });
  report.push('Tauri: preferences, position reset and restore defaults');

  log('6b. help page');
  await navigate(settings, '帮助', '帮助');
  assert.equal(await settings.locator('.help-card').count(), 6);
  assert.match(await settings.locator('.help-page').innerText(), /随机构图/);
  await settings.screenshot({ path: join(shots, 'settings-help.png') });
  report.push('Tauri: dedicated Help page renders');

  log('7. persistence across relaunch');
  await navigate(settings, '外观风格', '外观风格');
  await settings.locator('.theme-card', { hasText: '瑞士极简' }).click();
  await waitFor(async () => (await readConfig()).theme === 'swiss', { message: 'swiss saved' });
  await waitSaved(settings);
  await delay(300);
  assert.deepEqual(pageErrors, [], `Tauri renderer errors: ${pageErrors.join('; ')}`);
  await stopTauri();
  await launchTauri();
  assert.equal(await overlayTheme(), 'swiss');
  const finalConfig = await readConfig();
  assert.equal(finalConfig.theme, 'swiss');
  assert.equal(finalConfig.buttons.length, 4);
  await expandOverlay();
  assert.equal(await overlay.locator('.tile').count(), 4);
  await overlay.screenshot({ path: join(shots, 'overlay-open-swiss-relaunch.png'), omitBackground: true });
  await collapseOverlay();
  assert.deepEqual(pageErrors, [], `Tauri renderer errors after relaunch: ${pageErrors.join('; ')}`);
  report.push('Tauri: theme and config survive a relaunch');

  log('ALL PASSED');
  for (const item of report) log(` ✓ ${item}`);
} catch (error) {
  console.error('[tauri-e2e] FAILED:', error);
  try {
    if (settings) {
      await settings.screenshot({ path: join(shots, 'failure-settings.png') }).catch(() => {});
      await settings.locator('.page-body').screenshot({ path: join(shots, 'failure-page.png') }).catch(() => {});
    }
    if (overlay) {
      await overlay.screenshot({ path: join(shots, 'failure-overlay.png'), omitBackground: true }).catch(() => {});
    }
    console.error('pageErrors:', pageErrors);
  } catch {
    // ignore diagnostics
  }
  process.exitCode = 1;
} finally {
  await stopTauri();
  if (!process.env.FLOATDOCK_KEEP_TMP) {
    await rm(base, { recursive: true, force: true }).catch(() => {});
  } else {
    log('kept temp dir:', base);
  }
}
