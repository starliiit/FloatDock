/**
 * Windows-only real-input smoke test. Drives the actual mouse cursor through
 * user32.dll to verify OS-level hit testing, hover labels, margin-close,
 * dragging and right-click settings — things DOM-level clicks cannot cover.
 *
 * Usage: npm run build && node scripts/os-smoke.mjs
 */
import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32') {
  console.log('[os-smoke] skipped: Windows-only test');
  process.exit(0);
}

const root = resolve(process.cwd());
const base = await mkdtemp(join(tmpdir(), 'floatdock-os-'));
const userData = join(base, 'userdata');
const workspace = join(base, 'workspace');
await import('node:fs/promises').then((fs) => fs.mkdir(workspace, { recursive: true }));

const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
const log = (...args) => console.log('[os-smoke]', ...args);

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
  throw new Error(`Timed out waiting for ${message}${lastError ? `: ${lastError.message}` : ''}`);
}

const CS_HEADER = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class NativeMouse {
  [DllImport("user32.dll", SetLastError=true)] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll", SetLastError=true)] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);
}
"@
`;

function runPs(script) {
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `${CS_HEADER}\n${script}`],
    { encoding: 'utf8', timeout: 30000 }
  );
  if (result.status !== 0) {
    throw new Error(`PowerShell failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

function mouseMove(x, y) {
  runPs(`[NativeMouse]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null; Start-Sleep -Milliseconds 150;`);
}

function mouseClick(x, y, right = false) {
  const down = right ? 8 : 2;
  const up = right ? 16 : 4;
  runPs(
    `[NativeMouse]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null; Start-Sleep -Milliseconds 200; ` +
      `[NativeMouse]::mouse_event(${down},0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 80; ` +
      `[NativeMouse]::mouse_event(${up},0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 150;`
  );
}

function mouseDrag(fromX, fromY, toX, toY, steps = 24) {
  let script = `[NativeMouse]::SetCursorPos(${Math.round(fromX)}, ${Math.round(fromY)}) | Out-Null; Start-Sleep -Milliseconds 200; `;
  script += `[NativeMouse]::mouse_event(2,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 100; `;
  for (let step = 1; step <= steps; step += 1) {
    const ratio = step / steps;
    const x = fromX + (toX - fromX) * ratio;
    const y = fromY + (toY - fromY) * ratio;
    script += `[NativeMouse]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null; Start-Sleep -Milliseconds 28; `;
  }
  script += `[NativeMouse]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 200;`;
  runPs(script);
}

async function state(app, overlay) {
  const native = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((candidate) =>
      candidate.webContents.getURL().includes('overlay.html')
    );
    return win ? { bounds: win.getBounds(), focused: win.isFocused(), visible: win.isVisible() } : null;
  });
  const phase = await overlay.locator('.overlay').getAttribute('data-phase');
  const corner = await overlay.locator('.overlay').getAttribute('data-corner');
  return { ...native, phase, corner };
}

let app;
let overlay;

async function clickUntil(x, y, predicate, label, { right = false, attempts = 3 } = {}) {
  let lastState;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    mouseClick(x, y, right);
    try {
      await waitFor(predicate, { timeout: 2000, message: label });
      return;
    } catch (error) {
      lastState = await state(app, overlay);
      log(`${label}: attempt ${attempt} missed (${JSON.stringify(lastState)})`);
    }
  }
  throw new Error(`Failed to ${label}; last state ${JSON.stringify(lastState)}`);
}

try {
  app = await electron.launch({
    args: ['.'],
    cwd: root,
    env: { ...process.env, FLOATDOCK_USER_DATA: userData, FLOATDOCK_WORKSPACE: workspace },
    timeout: 60000
  });
  overlay = await app.firstWindow();
  await overlay.waitForSelector('.overlay', { timeout: 15000 });
  await delay(1400);

  let s = await state(app, overlay);
  log('initial', JSON.stringify(s));
  assert.equal(s.phase, 'collapsed');
  assert.equal(s.bounds.width, 140);
  let ballX = s.bounds.x + 70;
  let ballY = s.bounds.y + 70;

  log('real click on collapsed ball -> expand');
  await clickUntil(ballX, ballY, async () => (await state(app, overlay)).phase === 'expanded', 'expand after real click');
  await delay(650);
  s = await state(app, overlay);
  log('expanded', JSON.stringify(s));
  assert.equal(s.bounds.width, 460);
  assert.equal(s.bounds.height, 432);
  assert.equal(s.focused, true);

  log('real hover on first tile shows its label; real click runs it');
  const tileBox = await overlay.locator('.tile').first().boundingBox();
  assert.ok(tileBox);
  const tileX = s.bounds.x + tileBox.x + tileBox.width / 2;
  const tileY = s.bounds.y + tileBox.y + tileBox.height / 2;
  mouseMove(tileX, tileY);
  await delay(350);
  const hoverOpacity = await overlay.locator('.tile').first().locator('.tile__name').evaluate((el) => getComputedStyle(el).opacity);
  assert.equal(hoverOpacity, '1');
  await clickUntil(
    tileX,
    tileY,
    async () => {
      try {
        const text = await readFile(join(workspace, '系统信息.log'), 'utf8');
        return text.includes('[EXIT] code=0') && text.includes('FloatDock 系统信息');
      } catch {
        return false;
      }
    },
    'run tile via real click',
    { attempts: 2 }
  );
  log('real click run produced a complete log');

  log('real click on the transparent margin closes the dock');
  // Local (18, 22) is transparent: far from the cluster and the ball.
  const passX = s.bounds.x + 18;
  const passY = s.bounds.y + 22;
  mouseMove(passX, passY);
  await delay(300);
  await clickUntil(
    passX,
    passY,
    async () => (await state(app, overlay)).phase === 'collapsed',
    'close on transparent margin click',
    { attempts: 2 }
  );
  await delay(350);
  s = await state(app, overlay);
  log('after margin click', JSON.stringify(s));
  assert.equal(s.bounds.width, 140);

  log('real drag the ball toward the upper middle of the screen');
  let center = { x: s.bounds.x + 70, y: s.bounds.y + 70 };
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    mouseDrag(center.x, center.y, 1200, 470);
    await delay(450);
    s = await state(app, overlay);
    if (Math.abs(s.bounds.x + 70 - 1200) <= 2 && Math.abs(s.bounds.y + 70 - 470) <= 2) break;
    log(`drag attempt ${attempt} landed at`, JSON.stringify(s.bounds));
    center = { x: s.bounds.x + 70, y: s.bounds.y + 70 };
  }
  log('after drag', JSON.stringify(s));
  assert.equal(s.phase, 'collapsed');
  assert.ok(Math.abs(s.bounds.x + 70 - 1200) <= 2, `expected x≈1200, got ${s.bounds.x + 70}`);
  assert.ok(Math.abs(s.bounds.y + 70 - 470) <= 2, `expected y≈470, got ${s.bounds.y + 70}`);
  const config = JSON.parse(await readFile(join(userData, 'config.json'), 'utf8'));
  assert.ok(Math.abs(config.ball.x - (s.bounds.x + 70)) <= 1.5);
  assert.ok(Math.abs(config.ball.y - (s.bounds.y + 70)) <= 1.5);

  log('real click at the new position opens top-right (ball is above the vertical centre)');
  ballX = s.bounds.x + 70;
  ballY = s.bounds.y + 70;
  await clickUntil(ballX, ballY, async () => (await state(app, overlay)).phase === 'expanded', 'expand at new position');
  await delay(650);
  s = await state(app, overlay);
  log('expanded top-right', JSON.stringify(s));
  assert.equal(s.corner, 'right-top');
  assert.ok(s.bounds.x + 460 <= 1920 && s.bounds.y >= 0);

  log('real click the ball collapses again');
  const ballLocal = await overlay.locator('.ball').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await clickUntil(
    s.bounds.x + ballLocal.x,
    s.bounds.y + ballLocal.y,
    async () => (await state(app, overlay)).phase === 'collapsed',
    'collapse via ball click'
  );
  await delay(350);
  s = await state(app, overlay);

  log('real right-click opens settings');
  const settingsPromise = app.waitForEvent('window', { timeout: 12000 });
  await clickUntil(
    s.bounds.x + 70,
    s.bounds.y + 70,
    async () => {
      const hasSettings = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((candidate) => candidate.webContents.getURL().includes('settings.html'))
      );
      return hasSettings;
    },
    'open settings via right click',
    { right: true, attempts: 2 }
  );
  const settings = await settingsPromise;
  await settings.waitForSelector('.settings-root', { timeout: 15000 });
  assert.ok(settings.url().includes('settings.html'));
  log('settings opened by right click');

  console.log('[os-smoke] ALL PASSED');
} catch (error) {
  console.error('[os-smoke] FAILED:', error);
  process.exitCode = 1;
} finally {
  if (app) await app.close().catch(() => {});
  await rm(base, { recursive: true, force: true }).catch(() => {});
}
