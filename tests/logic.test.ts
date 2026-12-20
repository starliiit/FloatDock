import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultBallCenter,
  computeExpandedLayout,
  clampCollapsedBallCenter,
  computeCollapsedBounds,
  defaultGlyphStyle,
  dockMetrics,
  formatBytes,
  isHanCharacter,
  isLegacyGlyphStyle,
  isScriptTask,
  isValidGlyphText,
  joinPath,
  logArchivePaths,
  logLimitBytes,
  nextGlyphStyle,
  normalizeDockSize,
  normalizeGlyphStyle,
  normalizeGlyphText,
  randomGlyphStyle,
  resolveLogTarget,
  sanitizeLogBase,
  suggestGlyphText,
  validateConfig,
  validateButton
} from '../src/shared/logic';
import {
  buildGlyphRecipe,
  contrastRatio,
  glyphFontSize,
  GLYPH_LAYOUTS
} from '../src/shared/glyph-style';
import {
  DEFAULT_DOCK_SIZE,
  DEFAULT_LOG_MAX_MB,
  DOCK_SIZE_MAX,
  DOCK_SIZE_MIN,
  LETTER_STYLE_COUNT,
  LOG_BACKUPS,
  LOG_MAX_BYTES,
  LOG_MAX_MB,
  LOG_MIN_MB,
  OVERLAY
} from '../src/shared/constants';
import type { ActionButton, DockConfig } from '../src/shared/types';

function makeButton(patch: Partial<ActionButton> = {}): ActionButton {
  return {
    id: 'b1',
    name: '构建项目',
    icon: { type: 'builtin', name: 'rocket' },
    program: 'npm',
    args: ['run', 'build'],
    cwd: 'C:\\work\\project',
    logDir: '',
    windowMode: 'auto',
    logEnabled: true,
    logMaxMB: DEFAULT_LOG_MAX_MB,
    ...patch
  };
}

test('default ball position and collapsed bounds stay inside the work area', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const center = defaultBallCenter(area);
  assert.deepEqual(center, { x: 1850, y: 970 });
  const { bounds, ball } = computeCollapsedBounds(center);
  assert.deepEqual(bounds, { x: 1780, y: 900, width: 140, height: 140 });
  assert.deepEqual(ball, { x: 70, y: 70 });
});

test('expanded layout opens toward the screen centre and keeps the ball in place', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };

  const br = computeExpandedLayout({ x: 1860, y: 980 }, area);
  assert.deepEqual(br.bounds, { x: 1460, y: 608, width: 460, height: 432 });
  assert.deepEqual(br.layout.corner, { horizontal: 'right', vertical: 'bottom' });
  assert.equal(br.bounds.x + br.layout.ballX, 1860);
  assert.equal(br.bounds.y + br.layout.ballY, 980);

  const tl = computeExpandedLayout({ x: 64, y: 64 }, area);
  assert.deepEqual(tl.layout.corner, { horizontal: 'left', vertical: 'top' });
  assert.ok(tl.bounds.x >= area.x && tl.bounds.y >= area.y);
  assert.equal(tl.bounds.x + tl.layout.ballX, 64);
  assert.equal(tl.bounds.y + tl.layout.ballY, 64);

  const secondary = { x: -1920, y: -200, width: 1920, height: 1080 };
  const topRight = computeExpandedLayout({ x: -70, y: -90 }, secondary);
  assert.deepEqual(topRight.layout.corner, { horizontal: 'right', vertical: 'top' });
  assert.ok(topRight.bounds.x >= secondary.x);
  assert.ok(topRight.bounds.x + topRight.bounds.width <= secondary.x + secondary.width);
  assert.equal(topRight.bounds.x + topRight.layout.ballX, -70);
  assert.equal(topRight.bounds.y + topRight.layout.ballY, -90);

  const small = { x: 0, y: 0, width: 800, height: 600 };
  const tiny = computeExpandedLayout({ x: 740, y: 540 }, small);
  assert.equal(tiny.bounds.width, OVERLAY.expandedWidth);
  assert.equal(tiny.bounds.height, OVERLAY.expandedHeight);
  assert.ok(tiny.bounds.x + tiny.bounds.width <= small.width);
  assert.ok(tiny.bounds.y + tiny.bounds.height <= small.height);
});

test('collapsed drag clamping keeps the whole window visible', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(clampCollapsedBallCenter({ x: 4000, y: -500 }, area), {
    x: 1920 - 70,
    y: 70
  });
  assert.deepEqual(clampCollapsedBallCenter({ x: 400, y: 300 }, area), { x: 400, y: 300 });
});

test('generated glyph text accepts 1–4 English letters or 1–2 Chinese characters', () => {
  assert.equal(normalizeGlyphText('a1b!'), 'AB');
  assert.equal(normalizeGlyphText('z'), 'Z');
  assert.equal(normalizeGlyphText(''), '');
  assert.equal(normalizeGlyphText('a-b-c-d-e'), 'ABCD');
  assert.equal(normalizeGlyphText('abcdef'), 'ABCD');
  assert.equal(normalizeGlyphText('浮坞设计'), '浮坞');
  assert.equal(normalizeGlyphText('A中B'), '中');
  assert.equal(normalizeGlyphText('浮a'), '浮');

  for (const valid of ['A', 'Z', 'AB', 'VSCO', '浮', '坞', '浮坞', '系统']) {
    assert.equal(isValidGlyphText(valid), true, valid);
  }
  for (const invalid of ['', 'ABCDE', '浮坞设', 'A浮', 'a', 'AB C']) {
    assert.equal(isValidGlyphText(invalid), false, invalid);
  }
  assert.equal(isHanCharacter('浮'), true);
  assert.equal(isHanCharacter('A'), false);

  // Legacy two-letter hash is preserved (SI keeps style 2); other inputs hash deterministically.
  assert.equal(defaultGlyphStyle('SI'), 2);
  assert.equal(defaultGlyphStyle('si'), defaultGlyphStyle('SI'));
  assert.equal(defaultGlyphStyle('AB'), defaultGlyphStyle('ab'));
  for (const sample of ['AB', 'SI', 'VS', 'GO', 'UI', 'ZX', 'A', 'VSCO', '浮', '浮坞']) {
    const style = defaultGlyphStyle(sample);
    assert.ok(style >= 0 && style < LETTER_STYLE_COUNT, sample);
  }
  // Built-in styles 0–5 are followed by an unbounded procedural sequence.
  assert.equal(nextGlyphStyle(0), 1);
  assert.equal(nextGlyphStyle(5), 6);
  assert.equal(nextGlyphStyle(6), 7);
  assert.equal(nextGlyphStyle(-1), 1);
  assert.equal(isLegacyGlyphStyle(5), true);
  assert.equal(isLegacyGlyphStyle(6), false);
  assert.equal(normalizeGlyphStyle(12.9), 12);
  assert.equal(normalizeGlyphStyle(-5), 0);
  assert.equal(normalizeGlyphStyle(Number.NaN), 0);

  assert.equal(suggestGlyphText('系统信息'), '系统');
  assert.equal(suggestGlyphText('流式输出'), '流式');
  assert.equal(suggestGlyphText('VS Code'), 'VSCO');
  assert.equal(suggestGlyphText('R'), 'R');
  assert.equal(suggestGlyphText('12345'), 'AB');
});

test('procedural glyph recipes are deterministic, varied and legible', () => {
  assert.deepEqual(buildGlyphRecipe(6), buildGlyphRecipe(6));
  assert.deepEqual(buildGlyphRecipe(123456), buildGlyphRecipe(123456));
  assert.notDeepEqual(buildGlyphRecipe(6), buildGlyphRecipe(7));
  assert.equal(randomGlyphStyle(() => 0), 6);
  assert.equal(randomGlyphStyle(() => 0.5), 500003);
  assert.equal(randomGlyphStyle(() => 0.9999999), 999999);
  assert.equal(randomGlyphStyle(() => 2), 999999);
  assert.equal(randomGlyphStyle(() => -1), 6);

  const seen = new Set<string>();
  let minContrast = Infinity;
  let minAccentContrast = Infinity;
  for (let style = 6; style < 406; style += 1) {
    const recipe = buildGlyphRecipe(style);
    const ratio = contrastRatio(recipe.palette.bg, recipe.palette.fg);
    minContrast = Math.min(minContrast, ratio);
    assert.ok(ratio >= 4.49, `style ${style} contrast ${ratio}`);
    const accentRatio = contrastRatio(recipe.palette.bg, recipe.palette.accent);
    minAccentContrast = Math.min(minAccentContrast, accentRatio);
    assert.ok(accentRatio >= 2.09, `style ${style} accent contrast ${accentRatio}`);

    assert.ok((GLYPH_LAYOUTS as readonly string[]).includes(recipe.layout));
    assert.ok(recipe.rotation >= -4.5 && recipe.rotation <= 4.5);
    assert.ok(recipe.fontScale >= 0.95 && recipe.fontScale <= 1.02);
    assert.equal(recipe.accent.tone, 'accent');
    assert.ok(recipe.secondary.tone === 'accent' || recipe.secondary.tone === 'soft');
    assert.ok(recipe.secondary.inset >= 7 && recipe.secondary.inset <= 11);
    assert.ok(recipe.secondary.width <= 20 && recipe.secondary.height <= 9.5);

    // Compact accents for centered/edge layouts stay in the outer corner;
    // generous accents only appear opposite a corner-anchored text block.
    const cornerLayout = ['bottom-left', 'bottom-right', 'top-left', 'top-right'].includes(recipe.layout);
    if (cornerLayout) {
      assert.ok(recipe.accent.inset <= 8 && recipe.accent.inset >= -14);
    } else {
      assert.ok(recipe.accent.inset >= 7 && recipe.accent.inset <= 10, `compact inset ${style}`);
      assert.ok(recipe.accent.width <= 28 && recipe.accent.height <= 26, `compact size ${style}`);
    }
    // Font sizes are bounded so text never collapses or overflows.
    for (const [script, length] of [
      ['latin', 1],
      ['latin', 2],
      ['latin', 3],
      ['latin', 4],
      ['han', 1],
      ['han', 2]
    ] as const) {
      const size = glyphFontSize(script, length, recipe.layout, recipe.fontScale);
      assert.ok(size >= 22 && size <= 57.2, `font ${style} ${script}${length} = ${size}`);
    }
    seen.add(`${recipe.layout}|${recipe.palette.bg}|${recipe.accent.kind}|${recipe.pattern.kind}`);
  }
  assert.ok(minContrast >= 4.49);
  assert.ok(minAccentContrast >= 2.09);
  assert.ok(seen.size > 380, `expected varied recipes, got ${seen.size}`);
});

test('dock size scales the entire dock with 1px precision', () => {
  assert.equal(DEFAULT_DOCK_SIZE, 68);
  assert.equal(DOCK_SIZE_MIN, 40);
  assert.equal(DOCK_SIZE_MAX, 140);
  assert.equal(normalizeDockSize(80), 80);
  assert.equal(normalizeDockSize(79.6), 80);
  assert.equal(normalizeDockSize(1), 40);
  assert.equal(normalizeDockSize(999), 140);
  assert.equal(normalizeDockSize(Number.NaN), 68);

  const metrics = dockMetrics(80);
  assert.equal(metrics.size, 80);
  assert.equal(metrics.collapsedSize, 165);
  assert.equal(metrics.expandedWidth, 541);
  assert.equal(metrics.expandedHeight, 508);

  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const collapsed = computeCollapsedBounds({ x: 1860, y: 980 }, 80);
  assert.equal(collapsed.bounds.width, 165);
  assert.equal(collapsed.bounds.height, 165);
  assert.equal(collapsed.bounds.x + collapsed.ball.x, 1860);
  assert.equal(collapsed.bounds.y + collapsed.ball.y, 980);

  const expanded = computeExpandedLayout({ x: 1860, y: 980 }, area, 80);
  assert.equal(expanded.bounds.width, 541);
  assert.equal(expanded.bounds.height, 508);
  assert.ok(expanded.bounds.x >= area.x && expanded.bounds.x + expanded.bounds.width <= area.x + area.width);
  assert.ok(expanded.bounds.y >= area.y && expanded.bounds.y + expanded.bounds.height <= area.y + area.height);
  assert.equal(expanded.bounds.x + expanded.layout.ballX, 1860);
  assert.equal(expanded.bounds.y + expanded.layout.ballY, 980);

  assert.deepEqual(clampCollapsedBallCenter({ x: 5000, y: -200 }, area, 80), {
    x: 1920 - 82.5,
    y: 82.5
  });
  const center = defaultBallCenter(area, 80);
  assert.deepEqual(center, { x: 1920 - 82.5, y: 1040 - 82.5 });
  // Expanded geometry is unchanged for the default 68px size: the extra
  // collapsed-window margin only prevents theme shadows from being clipped.
  assert.deepEqual(computeExpandedLayout({ x: 1850, y: 970 }, area).bounds, {
    x: 1460,
    y: 608,
    width: 460,
    height: 432
  });
});

test('script task detection covers script files, script hosts and script arguments', () => {
  const scriptButton = (program: string, args: string[] = []) => isScriptTask({ program, args });

  // Direct script files (any case, quoted or full path).
  for (const program of [
    'C:\\Tools\\convert.bat',
    'twitter-dl.CMD',
    '"C:\\My Scripts\\build.ps1"',
    'scripts/clean.py',
    'run.js',
    'C:\\Users\\me\\task.vbs'
  ]) {
    assert.equal(scriptButton(program), true, program);
  }

  // Script hosts / interpreters, including inline -Command / -e tasks.
  for (const program of [
    'powershell.exe',
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'pwsh',
    'cmd.exe',
    'node',
    'C:\\Program Files\\nodejs\\node.exe',
    'python.exe',
    'py',
    'npm',
    'bash'
  ]) {
    assert.equal(scriptButton(program, ['-NoProfile', '-Command', 'Write-Output 1']), true, program);
  }

  // Script passed as an argument to a generic host.
  assert.equal(scriptButton('C:\\Tools\\runner.exe', ['--file', 'jobs\\nightly.ps1']), true);
  assert.equal(scriptButton('C:\\Tools\\runner.exe', ['C:\\jobs\\backup.bat']), true);

  // GUI applications / normal executables are not script tasks.
  for (const program of ['notepad.exe', 'explorer.exe', 'chrome.exe', 'C:\\Windows\\System32\\mspaint.exe', '']) {
    assert.equal(scriptButton(program), false, program);
  }
  assert.equal(scriptButton('notepad.exe', ['C:\\notes.txt']), false);
  assert.equal(isScriptTask({ program: 'node', args: ['-e', "console.log('a.js')"] }), true);
});

test('log target defaults to the working directory and supports overrides', () => {
  const button = makeButton();
  assert.deepEqual(resolveLogTarget(button), {
    directory: 'C:\\work\\project',
    fileName: '构建项目.log',
    path: 'C:\\work\\project\\构建项目.log'
  });

  assert.deepEqual(resolveLogTarget({ ...button, logDir: 'D:\\logs\\' }), {
    directory: 'D:\\logs\\',
    fileName: '构建项目.log',
    path: 'D:\\logs\\构建项目.log'
  });

  assert.equal(sanitizeLogBase('a/b:c*d?"e<f>g|h'), 'abcdefgh');
  assert.equal(sanitizeLogBase('  my   server  '), 'my-server');
  assert.equal(sanitizeLogBase('CON'), 'log-CON');
  assert.equal(sanitizeLogBase('...'), 'button');
  assert.equal(sanitizeLogBase(''), 'button');
  assert.ok(sanitizeLogBase('x'.repeat(200)).length <= 48);

  assert.equal(joinPath('/var/log', 'app.log'), '/var/log/app.log');
  assert.equal(joinPath('/', 'app.log'), '/app.log');
  assert.equal(joinPath('C:\\', 'app.log'), 'C:\\app.log');
  assert.equal(joinPath('app.log-dir', 'x'), 'app.log-dir/x');
  assert.deepEqual(logArchivePaths('C:\\a\\b.log'), [
    'C:\\a\\b.log.1',
    'C:\\a\\b.log.2',
    'C:\\a\\b.log.3'
  ]);
});

test('validation covers glyph text, logging toggle and configurable log size', () => {
  const good = makeButton();
  assert.deepEqual(validateButton(good, [good]), []);

  assert.ok(validateButton(makeButton({ name: '  ' }), [good]).some((e) => e.includes('名称')));
  assert.ok(
    validateButton(makeButton({ id: 'b2', name: '构建项目' }), [good]).some((e) => e.includes('重复'))
  );
  assert.ok(validateButton(makeButton({ program: '' }), [good]).some((e) => e.includes('程序')));
  assert.ok(validateButton(makeButton({ cwd: '' }), [good]).some((e) => e.includes('工作目录')));
  assert.ok(
    validateButton(makeButton({ cwd: 'relative/path' }), [good]).some((e) => e.includes('完整路径'))
  );
  assert.ok(
    validateButton(makeButton({ logDir: 'logs' }), [good]).some((e) => e.includes('日志目录'))
  );

  // Glyph text: 1–4 English letters or 1–2 Chinese characters.
  for (const letters of ['', 'ABCDE', '浮坞设', 'A浮']) {
    assert.ok(
      validateButton(makeButton({ icon: { type: 'letters', letters, style: 0 } }), [good]).some((e) =>
        e.includes('文字图案')
      ),
      letters
    );
  }
  for (const letters of ['A', 'AB', 'VSCO', '浮', '浮坞']) {
    assert.deepEqual(
      validateButton(makeButton({ icon: { type: 'letters', letters, style: 0 } }), [good]),
      [],
      letters
    );
  }

  // Log size: 1–100 MB when logging is enabled; ignored when logging is off.
  for (const logMaxMB of [1, 5, 12.5, 100]) {
    assert.deepEqual(validateButton(makeButton({ logMaxMB }), [good]), [], String(logMaxMB));
  }
  for (const logMaxMB of [0, -1, 101, Number.NaN]) {
    assert.ok(
      validateButton(makeButton({ logMaxMB }), [good]).some((e) => e.includes('日志文件大小')),
      String(logMaxMB)
    );
  }
  assert.deepEqual(validateButton(makeButton({ logEnabled: false, logMaxMB: 0 }), [good]), []);

  assert.equal(logLimitBytes(5), 5 * 1024 * 1024);
  assert.equal(logLimitBytes(0), 1 * 1024 * 1024);
  assert.equal(logLimitBytes(500), 100 * 1024 * 1024);
  assert.equal(LOG_MIN_MB, 1);
  assert.equal(LOG_MAX_MB, 100);
  assert.equal(LOG_MAX_BYTES, 5 * 1024 * 1024);

  const result = validateConfig({
    buttons: [good, makeButton({ id: 'b2', name: '坏的', program: '', cwd: '/tmp' })]
  });
  assert.equal(result.valid, false);
  assert.equal(result.errorCount, 1);
  assert.ok(result.buttonErrors.b2?.length === 1);
});

test('formatting and default log constants', () => {
  assert.equal(DEFAULT_LOG_MAX_MB, 5);
  assert.equal(LOG_BACKUPS, 3);
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(LOG_MAX_BYTES), '5.00 MB');
  assert.equal(formatBytes(100 * 1024 * 1024), '100.00 MB');
});

test('config validation accepts a complete empty or populated config', () => {
  const config: DockConfig = {
    version: 1,
    theme: 'neu',
    logo: 'orbit',
    ballShape: 'circle',
    dockSize: DEFAULT_DOCK_SIZE,
    buttons: [],
    ball: { x: null, y: null },
    preferences: { launchAtLogin: false, autoCollapse: true }
  };
  assert.equal(validateConfig(config).valid, true);
  config.buttons = [makeButton()];
  assert.equal(validateConfig(config).valid, true);
});
