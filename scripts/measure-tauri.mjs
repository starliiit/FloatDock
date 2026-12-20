/**
 * Measures the Tauri variant's real runtime resource usage on Windows.
 * Launches the release binary with WebView2 remote debugging, drives the UI
 * over CDP and samples the whole process tree (floatdock-tauri.exe + all
 * msedgewebview2.exe children). Metrics match scripts/measure-runtime.mjs.
 */
import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32') {
  console.error('This measurement script currently supports Windows only.');
  process.exit(1);
}

const root = resolve(process.cwd());
const candidates = [
  process.env.TAURI_EXE,
  join(root, 'tauri/src-tauri/target/x86_64-pc-windows-gnu/release/floatdock-tauri.exe'),
  join(root, 'tauri/src-tauri/target/release/floatdock-tauri.exe'),
  join(root, 'tauri/src-tauri/target/debug/floatdock-tauri.exe')
].filter(Boolean);
const exe = candidates.find((candidate) => existsSync(candidate));
if (!exe) {
  console.error('Tauri binary not found. Build tauri/src-tauri first.');
  process.exit(1);
}
const logicalCpus = cpus().length;
const port = 9530;
const base = await mkdtemp(join(tmpdir(), 'floatdock-tauri-measure-'));
const userData = join(base, 'userdata');
const workspace = join(base, 'workspace');
await mkdir(workspace, { recursive: true });

const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
const log = (...args) => console.log(...args);
const mb = (bytes) => Number((bytes / 1024 / 1024).toFixed(1));
const fmtMb = (bytes) => `${mb(bytes).toFixed(1)} MB`;
const fmtPct = (value) => `${value.toFixed(2)}%`;

function ps(script) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true
  });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout.trim();
}

function sampleTree(rootPid) {
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$rootPid = ${rootPid}
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine
$ids = New-Object 'System.Collections.Generic.HashSet[int]'
$queue = New-Object 'System.Collections.Generic.Queue[int]'
[void]$ids.Add($rootPid); $queue.Enqueue($rootPid)
while ($queue.Count -gt 0) {
  $parent = $queue.Dequeue()
  foreach ($child in $all) {
    if ([int]$child.ParentProcessId -eq $parent -and -not $ids.Contains([int]$child.ProcessId)) {
      [void]$ids.Add([int]$child.ProcessId); $queue.Enqueue([int]$child.ProcessId)
    }
  }
}
$privateWs = @{}
Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object {
  if ($_.IDProcess -gt 0) { $privateWs[[int]$_.IDProcess] = [int64]$_.WorkingSetPrivate }
}
$rows = @()
foreach ($id in $ids) {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($null -eq $p) { continue }
  $info = $all | Where-Object { [int]$_.ProcessId -eq $id } | Select-Object -First 1
  $cmd = [string]$info.CommandLine
  $type = if ($p.ProcessName -like 'floatdock*') { 'app' } elseif ($cmd -match '--type=([a-zA-Z-]+)') { $Matches[1] } else { $p.ProcessName }
  $rows += [pscustomobject]@{
    pid = $id; name = $p.ProcessName; type = $type
    cpu = [double]$p.CPU; ws = [int64]$p.WorkingSet64; wsp = [int64]$privateWs[$id]
    priv = [int64]$p.PrivateMemorySize64; handles = [int]$p.HandleCount; threads = [int]$p.Threads.Count
  }
}
$rows | ConvertTo-Json -Compress
`;
  const output = ps(script);
  if (!output) return [];
  const parsed = JSON.parse(output);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function aggregate(rows) {
  return rows.reduce(
    (acc, row) => ({
      ws: acc.ws + row.ws,
      wsp: acc.wsp + (row.wsp || 0),
      priv: acc.priv + row.priv,
      handles: acc.handles + row.handles,
      threads: acc.threads + row.threads,
      cpu: acc.cpu + row.cpu
    }),
    { ws: 0, wsp: 0, priv: 0, handles: 0, threads: 0, cpu: 0 }
  );
}

async function measure(rootPid, seconds, label) {
  await delay(1200);
  const before = sampleTree(rootPid);
  const start = performance.now();
  await delay(seconds * 1000);
  const after = sampleTree(rootPid);
  const elapsed = (performance.now() - start) / 1000;
  const previous = new Map(before.map((row) => [row.pid, row.cpu]));
  let cpuDelta = 0;
  for (const row of after) cpuDelta += Math.max(0, row.cpu - (previous.get(row.pid) ?? 0));
  return {
    label,
    oneCore: (cpuDelta / elapsed) * 100,
    machine: (cpuDelta / (elapsed * logicalCpus)) * 100,
    total: aggregate(after),
    rows: after
  };
}

function printResult(result) {
  const { total } = result;
  log(
    `  CPU: ${fmtPct(result.oneCore)} of one core · ${fmtPct(result.machine)} of ${logicalCpus} logical CPUs` +
      `  |  Private WS Σ (Task Manager style): ${fmtMb(total.wsp)}  |  Working set Σ: ${fmtMb(total.ws)}  Private commit Σ: ${fmtMb(total.priv)}` +
      `  |  Handles: ${total.handles}  Threads: ${total.threads}  Processes: ${result.rows.length}`
  );
}

function printRows(rows) {
  for (const row of rows) {
    log(
      `      ${row.type.padEnd(16)} ${row.name.padEnd(22)} pid=${String(row.pid).padEnd(6)} PrivateWS=${fmtMb(row.wsp || 0).padStart(8)}  WS=${fmtMb(row.ws).padStart(8)}  Commit=${fmtMb(row.priv).padStart(8)}  Threads=${row.threads}`
    );
  }
}

async function closeSettingsWindow(rootPid, settings) {
  try {
    await settings.evaluate(() => window.close());
  } catch {
    // window.close may be denied; fall back to WM_CLOSE below
  }
  await delay(800);
  const stillThere = settings.isClosed() ? false : (() => true)();
  if (stillThere) {
    try {
      ps(`
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class WinClose {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static void Close(uint target) {
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == target && IsWindowVisible(h)) {
        var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
        if (sb.Length > 0) PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero);
      }
      return true;
    }, IntPtr.Zero);
  }
}
"@
[WinClose]::Close(${rootPid})
`);
    } catch {
      // ignore
    }
  }
  await delay(1800);
}

log(`FloatDock Tauri measurement · ${exe} · ${logicalCpus} logical CPUs`);
const child = spawn(exe, [], {
  cwd: root,
  env: {
    ...process.env,
    FLOATDOCK_TEST: '1',
    FLOATDOCK_DATA_DIR: userData,
    FLOATDOCK_WORKSPACE: workspace,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}${process.env.FLOATDOCK_TAURI_EXTRA_ARGS ? ` ${process.env.FLOATDOCK_TAURI_EXTRA_ARGS}` : ''}`
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true
});
const rootPid = child.pid;
let browser;
const results = [];
try {
  const start = performance.now();
  await (async () => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json`);
        const targets = await response.json();
        if (targets.some((target) => target.url.includes('overlay.html'))) return;
      } catch {
        // not ready yet
      }
      await delay(100);
    }
    throw new Error('Tauri overlay CDP target did not appear');
  })();
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  let overlay = null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    overlay = context.pages().find((page) => page.url().includes('overlay.html'));
    if (overlay && (await overlay.locator('.overlay').count())) break;
    await delay(100);
  }
  const coldStartMs = performance.now() - start;
  log(`\n[0] Cold start to interactive ball (including WebView2 launch + test harness): ${(coldStartMs / 1000).toFixed(2)} s`);

  log('\n[1] Collapsed idle · 20 s');
  const collapsed = await measure(rootPid, 20, 'collapsed idle');
  printResult(collapsed);
  log('\n    Processes while collapsed:');
  printRows(collapsed.rows);
  results.push(collapsed);

  await overlay.click('.ball');
  await delay(900);
  log('\n[2] Expanded idle (4 buttons visible) · 15 s');
  const expanded = await measure(rootPid, 15, 'expanded idle');
  printResult(expanded);
  results.push(expanded);

  await overlay.click('.dock-settings');
  let settings = null;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    settings = context.pages().find((page) => page.url().includes('settings.html'));
    if (settings && (await settings.locator('.settings-root').count())) break;
    await delay(100);
  }
  if (!settings) throw new Error('Tauri settings page did not open');
  log('\n[3] Settings open — Buttons page · 15 s');
  const settingsOpen = await measure(rootPid, 15, 'settings open');
  printResult(settingsOpen);
  log('\n    Processes with settings open:');
  printRows(settingsOpen.rows);
  results.push(settingsOpen);

  await settings.locator('.nav-item', { hasText: '外观风格' }).click();
  await delay(1000);
  log('\n[4] Settings open — Appearance page with three live theme previews · 10 s');
  const appearance = await measure(rootPid, 10, 'appearance page idle');
  printResult(appearance);
  results.push(appearance);

  await closeSettingsWindow(rootPid, settings);
  log('\n[5] After closing settings (back to collapsed ball) · 12 s');
  const afterClose = await measure(rootPid, 12, 'after closing settings');
  printResult(afterClose);
  log('\n    Processes after closing settings:');
  printRows(afterClose.rows);
  results.push(afterClose);

  const summary = {
    target: exe,
    logicalCpus,
    coldStartSeconds: Number((coldStartMs / 1000).toFixed(2)),
    scenarios: results.map((result) => ({
      label: result.label,
      cpuOneCorePct: Number(result.oneCore.toFixed(2)),
      cpuMachinePct: Number(result.machine.toFixed(3)),
      privateWorkingSetSumBytes: result.total.wsp,
      workingSetSumBytes: result.total.ws,
      privateBytesSum: result.total.priv,
      handles: result.total.handles,
      threads: result.total.threads,
      processes: result.rows.length
    }))
  };
  log('\nJSON summary:');
  log(JSON.stringify(summary, null, 2));
} catch (error) {
  console.error('Measurement failed:', error);
  process.exitCode = 1;
} finally {
  if (browser) await Promise.race([browser.close().catch(() => {}), delay(1500)]);
  if (rootPid) spawnSync('taskkill', ['/PID', String(rootPid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
  await delay(800);
  await rm(base, { recursive: true, force: true }).catch(() => {});
}
