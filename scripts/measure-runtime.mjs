/**
 * Measures FloatDock's real runtime resource usage on Windows.
 *
 * Scenarios: cold start, collapsed idle, expanded idle, settings open, after
 * closing settings. CPU is reported both as % of one core and % of total
 * machine capacity (sum of CPU time / (elapsed * logical processors)).
 *
 * Usage: npm run measure
 */
import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32') {
  console.error('This measurement script currently supports Windows only.');
  process.exit(1);
}

const root = resolve(process.cwd());
const packagedExe = join(root, 'release/win-unpacked/FloatDock.exe');
const usePackaged = existsSync(packagedExe) && !process.argv.includes('--dev');
const logicalCpus = cpus().length;
const base = await mkdtemp(join(tmpdir(), 'floatdock-measure-'));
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
[void]$ids.Add($rootPid)
$queue.Enqueue($rootPid)
while ($queue.Count -gt 0) {
  $parent = $queue.Dequeue()
  foreach ($child in $all) {
    if ([int]$child.ParentProcessId -eq $parent -and -not $ids.Contains([int]$child.ProcessId)) {
      [void]$ids.Add([int]$child.ProcessId)
      $queue.Enqueue([int]$child.ProcessId)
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
  $type = 'browser'
  $cmd = [string]$info.CommandLine
  if ($cmd -match '--type=([a-zA-Z-]+)') { $type = $Matches[1] }
  $sub = ''
  if ($cmd -match '--utility-sub-type=([^ ]+)') { $sub = ($Matches[1] -split '\\.')[-1] }
  $rows += [pscustomobject]@{
    pid = $id
    name = $p.ProcessName
    type = $type
    sub = $sub
    cpu = [double]$p.CPU
    ws = [int64]$p.WorkingSet64
    wsp = [int64]$privateWs[$id]
    priv = [int64]$p.PrivateMemorySize64
    handles = [int]$p.HandleCount
    threads = [int]$p.Threads.Count
  }
}
$rows | ConvertTo-Json -Compress
`;
  const out = ps(script);
  if (!out) return [];
  const parsed = JSON.parse(out);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function aggregate(rows) {
  return rows.reduce(
    (acc, row) => ({
      ws: acc.ws + row.ws,
      wsp: acc.wsp + row.wsp,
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
  const cpuByPid = new Map(before.map((row) => [row.pid, row.cpu]));
  let cpuDelta = 0;
  for (const row of after) {
    const previous = cpuByPid.get(row.pid) ?? 0;
    cpuDelta += Math.max(0, row.cpu - previous);
  }
  const total = aggregate(after);
  const oneCore = (cpuDelta / elapsed) * 100;
  const machine = (cpuDelta / (elapsed * logicalCpus)) * 100;
  return {
    label,
    elapsed,
    cpuDelta,
    oneCore,
    machine,
    total,
    rows: after
  };
}

function printResult(result) {
  const { total } = result;
  log(
    `  CPU: ${fmtPct(result.oneCore)} of one core · ${fmtPct(result.machine)} of ${logicalCpus} logical CPUs` +
      `  |  Private WS Σ (Task Manager style): ${fmtMb(total.wsp)}` +
      `  |  Working set Σ: ${fmtMb(total.ws)}  Private commit Σ: ${fmtMb(total.priv)}` +
      `  |  Handles: ${total.handles}  Threads: ${total.threads}  Processes: ${result.rows.length}`
  );
}

function printRows(rows) {
  for (const row of rows) {
    const label = row.sub ? `${row.type}(${row.sub})` : row.type;
    log(
      `      ${label.padEnd(22)} pid=${String(row.pid).padEnd(6)} PrivateWS=${fmtMb(row.wsp).padStart(8)}  WS=${fmtMb(row.ws).padStart(8)}  Commit=${fmtMb(row.priv).padStart(8)}  Threads=${row.threads}`
    );
  }
}

/**
 * Playwright wraps the executable in cmd.exe on Windows. Resolve the real
 * browser (main) process so the wrapper is not counted as part of FloatDock.
 */
function resolveAppPid(launcherPid) {
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine
$child = @($all | Where-Object {
  [int]$_.ParentProcessId -eq ${launcherPid} -and
  $_.Name -match '^(FloatDock|electron)\\.exe$' -and
  ([string]$_.CommandLine) -notmatch '--type='
}) | Select-Object -First 1
if ($null -ne $child) { [int]$child.ProcessId } else { ${launcherPid} }
`;
  const out = ps(script);
  const pid = Number.parseInt(out, 10);
  return Number.isFinite(pid) && pid > 0 ? pid : launcherPid;
}

const results = [];
let app;
try {
  log(`FloatDock runtime measurement · ${usePackaged ? 'packaged FloatDock.exe' : 'development build'} · ${logicalCpus} logical CPUs`);
  const launchStart = performance.now();
  app = await electron.launch(
    usePackaged
      ? {
          executablePath: packagedExe,
          args: [],
          env: { ...process.env, FLOATDOCK_USER_DATA: userData, FLOATDOCK_WORKSPACE: workspace },
          timeout: 60000
        }
      : {
          args: ['.'],
          cwd: root,
          env: { ...process.env, FLOATDOCK_USER_DATA: userData, FLOATDOCK_WORKSPACE: workspace },
          timeout: 60000
        }
  );
  const rootPid = resolveAppPid(app.process().pid);
  const overlay = await app.firstWindow();
  await overlay.waitForSelector('.overlay', { timeout: 20000 });
  await delay(500);
  const coldStartMs = performance.now() - launchStart;
  log(`\n[0] Cold start to interactive ball (including Playwright launch overhead): ${(coldStartMs / 1000).toFixed(2)} s`);

  const idleCollapsed = await measure(rootPid, 20, 'collapsed idle');
  log('\n[1] Collapsed idle · 20 s');
  printResult(idleCollapsed);
  log('\n    Processes while collapsed:');
  printRows(idleCollapsed.rows);
  results.push(idleCollapsed);

  await overlay.click('.ball');
  await delay(900);
  assert.equal(await overlay.locator('.overlay').getAttribute('data-phase'), 'expanded');
  const idleExpanded = await measure(rootPid, 15, 'expanded idle');
  log('\n[2] Expanded idle (4 buttons visible) · 15 s');
  printResult(idleExpanded);
  results.push(idleExpanded);

  const settingsPromise = app.waitForEvent('window', { timeout: 15000 });
  await overlay.click('.dock-settings');
  const settings = await settingsPromise;
  await settings.waitForSelector('.settings-root', { timeout: 15000 });
  await delay(1500);
  log('\n[3] Settings open — Buttons page · 15 s');
  const settingsOpen = await measure(rootPid, 15, 'settings open');
  printResult(settingsOpen);
  log('\n    Processes with settings open:');
  printRows(settingsOpen.rows);
  results.push(settingsOpen);

  // Heaviest visual page: appearance with four live CSS theme previews.
  await settings.locator('.nav-item', { hasText: '外观风格' }).click();
  await delay(1000);
  const appearanceIdle = await measure(rootPid, 10, 'appearance page idle');
  log('\n[4] Settings open — Appearance page with live theme previews · 10 s');
  printResult(appearanceIdle);
  results.push(appearanceIdle);

  await settings.close();
  await delay(2500);
  const afterClose = await measure(rootPid, 12, 'after closing settings');
  log('\n[5] After closing settings (back to collapsed ball) · 12 s');
  printResult(afterClose);
  log('\n    Processes after closing settings:');
  printRows(afterClose.rows);
  results.push(afterClose);

  const summary = {
    target: usePackaged ? packagedExe : 'development build',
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
  if (app) await app.close().catch(() => {});
  await rm(base, { recursive: true, force: true }).catch(() => {});
}
