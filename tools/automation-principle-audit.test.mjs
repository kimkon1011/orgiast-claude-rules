import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// テスト対象の関数を import
const mod = await import('./automation-principle-audit.mjs');
const {
  scanScript, resolveScripts, classifyTask, kyuuProbe, renderMarkdown, main,
} = mod;

// ── scanScript ──
test('scanScript: DownloadsToKyuu 相当の台本', () => {
  const text = `$kyuu = Join-Path $env:USERPROFILE\\Downloads '\\旧'
Get-ChildItem $env:USERPROFILE\\Downloads | Move-Item -Destination "$env:USERPROFILE\\Downloads\\$kyuu"`;
  const result = scanScript(text);
  assert.strictEqual(result.fileOps.length, 1);
  assert.match(result.fileOps[0].op, /Move-Item/i);
  assert.ok(result.userPaths.length > 0);
  assert.strictEqual(result.hasLedger, false);
  assert.strictEqual(result.hasExclusion, false);
});

test('scanScript: 記録・除外つき', () => {
  const text = `$kyuu = Join-Path $env:USERPROFILE\\Downloads '\\旧'
$items = Get-ChildItem $env:USERPROFILE\\Downloads
# .git がなければ処理しない
if (-not (Test-Path ".git")) { exit }
foreach ($item in $items) {
  Move-Item -Path $item.FullName -Destination "$env:USERPROFILE\\Downloads\\$kyuu"
  Add-Content -Path "C:\\log\\moved.txt" -Value "$($item.Name) を移動しました"
}`;
  const result = scanScript(text);
  assert.strictEqual(result.fileOps.length, 1);
  assert.ok(result.hasLedger);
  assert.ok(result.hasExclusion);
});

test('scanScript: 利用者パスなし', () => {
  const text = `Remove-Item -Path "C:\\data\\*.bak" -Force`;
  const result = scanScript(text);
  assert.strictEqual(result.fileOps.length, 1);
  assert.strictEqual(result.userPaths.length, 0);
});

test('scanScript: robocopy with /MOVE flag', () => {
  const text = `robocopy C:\\src C:\\dst /E /MOVE`;
  const result = scanScript(text);
  assert.strictEqual(result.fileOps.length, 1);
  assert.match(result.fileOps[0].op, /robocopy/i);
});

test('scanScript: robocopy without destructive flag', () => {
  const text = `robocopy C:\\src C:\\dst /E`;
  const result = scanScript(text);
  assert.strictEqual(result.fileOps.length, 0);
});

test('scanScript: fs.rm と shutil.move', () => {
  const text = `fs.rmSync("/trash/x", { recursive: true, force: true });
shutil.move("/src/a.txt", "/dst/a.txt");
os.remove("/old/file.txt");`;
  const result = scanScript(text);
  assert.strictEqual(result.fileOps.length, 3);
});

test('scanScript: 除外キーワードが fileOps の近くにある', () => {
  const text = `Get-ChildItem $env:USERPROFILE\\Downloads
  | Where-Object { $_.Name -notmatch '^orgiast-' }
  | Move-Item -Destination $kyuu`;
  const result = scanScript(text);
  assert.strictEqual(result.fileOps.length, 1);
  assert.ok(result.hasExclusion);
});

test('scanScript: tmp ファイル操作は無視', () => {
  const text = `fs.renameSync(tmp, path.join(os.homedir(), '.claude', 'x.json'))`;
  const result = scanScript(text);
  assert.strictEqual(result.fileOps.length, 0);
});

test('scanScript: 利用者パスがファイル操作の20行後 → 近接なし', () => {
  const lines = [`const out = path.join(os.homedir(),'Downloads','旧');`];
  for (let i = 0; i < 19; i++) lines.push('');
  lines.push('fs.renameSync(a, b)');
  const text = lines.join('\n');
  const result = scanScript(text);
  // fileOps は検出される（temp 除外のみ）が、近接する userPaths はない
  assert.strictEqual(result.fileOps.length, 1);
  assert.strictEqual(result.userPaths.length, 0);
});

// ── classifyTask ──
test('classifyTask: (a) ファイル操作＋利用者パス・記録なし・Ready → red', () => {
  const task = { taskName: 'TestTask', state: 'Ready', lastRunTime: null, nextRunTime: null, triggers: [], description: '' };
  const scans = {
    TestTask: { fileOps: [{ line: 1, op: 'Move-Item', text: 'Move-Item ...' }], userPaths: ['Downloads'], hasLedger: false, hasExclusion: false },
  };
  const result = classifyTask(task, scans);
  assert.strictEqual(result.level, 'red');
  assert.ok(result.reasons.some(r => r.includes('記録なし')));
});

test('classifyTask: (b) Disabled・lastRun 30日前・kyuuProbe 3日前 → red（食い違い）', () => {
  const now = Date.now();
  const threeDaysAgo = new Date(now - 3 * 86400000).toISOString();
  const thirtyDaysAgo = new Date(now - 30 * 86400000).toISOString();
  const task = { taskName: 'TestTask', state: 'Disabled', lastRunTime: thirtyDaysAgo, nextRunTime: null, triggers: [], description: '' };
  const scans = {
    TestTask: { fileOps: [{ line: 1, op: 'Move-Item', text: 'Move-Item ...' }], userPaths: ['Downloads'], hasLedger: false, hasExclusion: false },
  };
  // ファイル操作による赤 + kyuuProbe による食い違いの赤
  const result = classifyTask(task, scans, { now, recentDays: 7, kyuuProbe: { latestMtime: threeDaysAgo, latestTimestamp: null, count: 10 } });
  assert.strictEqual(result.level, 'red');
  // kyuuProbe の食い違い理由を含む
  assert.ok(result.reasons.some(r => r.includes('移動先')));
});

test('classifyTask: (c) Disabled・lastRun 3日前 → red（食い違い）', () => {
  const now = Date.now();
  const threeDaysAgo = new Date(now - 3 * 86400000).toISOString();
  const task = { taskName: 'TestTask', state: 'Disabled', lastRunTime: threeDaysAgo, nextRunTime: null, triggers: [], description: '' };
  const scans = { TestTask: { fileOps: [], userPaths: [], hasLedger: false, hasExclusion: false } };
  const result = classifyTask(task, scans, { now, recentDays: 7 });
  assert.strictEqual(result.level, 'red');
  assert.ok(result.reasons.some(r => r.includes('最終実行')));
});

test('classifyTask: (d) 記録・除外つき → yellow', () => {
  const task = { taskName: 'TestTask', state: 'Ready', lastRunTime: null, nextRunTime: null, triggers: [], description: '' };
  const scans = {
    TestTask: { fileOps: [{ line: 1, op: 'Move-Item', text: 'Move-Item ...' }], userPaths: ['Downloads'], hasLedger: true, hasExclusion: true },
  };
  const result = classifyTask(task, scans);
  assert.strictEqual(result.level, 'yellow');
});

test('classifyTask: (e) 期限切れ単発で有効 → yellow', () => {
  const task = {
    taskName: 'TestTask', state: 'Ready',
    lastRunTime: new Date(Date.now() - 30 * 86400000).toISOString(),
    nextRunTime: null, // 次回なし＝期限切れ
    triggers: [{ type: 'MSFT_TaskTimeTrigger', enabled: true }],
    description: '',
  };
  const scans = { TestTask: { fileOps: [], userPaths: [], hasLedger: false, hasExclusion: false } };
  const result = classifyTask(task, scans);
  assert.strictEqual(result.level, 'yellow');
});

test('classifyTask: (f) 説明に「移管済み」で Ready → yellow', () => {
  const task = {
    taskName: 'OldTask', state: 'Ready',
    lastRunTime: null, nextRunTime: null, triggers: [], description: '移管済み',
  };
  const scans = { OldTask: { fileOps: [], userPaths: [], hasLedger: false, hasExclusion: false } };
  const result = classifyTask(task, scans);
  assert.strictEqual(result.level, 'yellow');
});

test('classifyTask: (g) ファイル操作なし → green', () => {
  const task = { taskName: 'InfoTask', state: 'Ready', lastRunTime: null, nextRunTime: null, triggers: [], description: '' };
  const scans = { InfoTask: { fileOps: [], userPaths: [], hasLedger: false, hasExclusion: false } };
  const result = classifyTask(task, scans);
  assert.strictEqual(result.level, 'green');
});

test('classifyTask: (h) gb-offload の Remove-Item gb-reports → red（記録なし）', () => {
  const task = { taskName: 'GbOffload', state: 'Ready', lastRunTime: null, nextRunTime: null, triggers: [], description: '' };
  const scans = {
    GbOffload: {
      fileOps: [{ line: 58, op: 'Remove-Item', text: 'Get-ChildItem $GB_REP -Filter "$Job-2*.md" | Remove-Item -Force' }],
      userPaths: ['gb-reports'],
      hasLedger: false,
      hasExclusion: false,
    },
  };
  const result = classifyTask(task, scans);
  assert.strictEqual(result.level, 'red');
});

test('classifyTask: (i) Work Folders Maintenance Work は黄にならない', () => {
  const task = {
    taskName: 'Work Folders Maintenance Work', state: 'Ready',
    lastRunTime: null, nextRunTime: null, triggers: [], description: '',
  };
  const scans = { 'Work Folders Maintenance Work': { fileOps: [], userPaths: [], hasLedger: false, hasExclusion: false } };
  const result = classifyTask(task, scans);
  assert.strictEqual(result.level, 'green');
});

// ── resolveScripts ──
test('resolveScripts: wscript → run-hidden.vbs → powershell → patrol.ps1', () => {
  const action = {
    execute: 'wscript.exe',
    arguments: '//nologo "C:\\x\\run-hidden.vbs" "powershell.exe" -NoProfile -File "C:\\y\\patrol.ps1" -Mode n',
  };
  const readFile = mock.fn();
  readFile.mock.mockImplementation((p) => {
    if (p.toString().endsWith('patrol.ps1')) return '# patrol script\nGet-ChildItem\n';
    if (p.toString().endsWith('run-hidden.vbs')) return 'CreateObject("WScript.Shell").Run WScript.Arguments(0)';
    throw new Error('not found');
  });
  const scripts = resolveScripts(action, readFile);
  // patrol.ps1 が見つかるはず
  const patrol = scripts.find(s => s.path?.endsWith('patrol.ps1'));
  assert.ok(patrol, 'patrol.ps1 should be resolved');
  assert.ok(!patrol.unreadable);
});

test('resolveScripts: node → a.mjs', () => {
  const action = {
    execute: 'node.exe',
    arguments: '"C:\\z\\a.mjs" --x',
  };
  const readFile = mock.fn();
  readFile.mock.mockImplementation((p) => {
    if (p.toString().endsWith('a.mjs')) return 'console.log("hello");\n';
    throw new Error('not found');
  });
  const scripts = resolveScripts(action, readFile);
  const amjs = scripts.find(s => s.path?.endsWith('a.mjs'));
  assert.ok(amjs, 'a.mjs should be resolved');
  assert.ok(!amjs.unreadable);
});

// ── kyuuProbe ──
test('kyuuProbe: 名前から時刻を抽出', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kyuu-probe-'));
  try {
    fs.writeFileSync(path.join(tempDir, 'orgiast-memoryserve_20261205-030004'), 'dummy');
    fs.writeFileSync(path.join(tempDir, 'somefile.txt'), 'dummy');
    const result = kyuuProbe(tempDir);
    assert.strictEqual(result.count, 2);
    assert.ok(result.latestTimestamp);
    // 2026-12-05T03:00:04 → JST はローカル扱いなので ISO 文字列に変換
    const ts = new Date(result.latestTimestamp);
    assert.strictEqual(ts.getUTCFullYear(), 2026);
    assert.strictEqual(ts.getUTCMonth(), 11); // 0-indexed: 12月
    assert.strictEqual(ts.getUTCDate(), 4);    // UTC 換算で前日になる可能性
    // 時刻が 03:00:04 JST 相当であること
    const hours = ts.getUTCHours();
    const minutes = ts.getUTCMinutes();
    // JST 2026-12-05 03:00:04 = UTC 2026-12-04 18:00:04
    assert.ok(hours === 18 || hours === 3, `Expected UTC 18 or 3, got ${hours}`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('kyuuProbe: 存在しないディレクトリ', () => {
  const result = kyuuProbe('C:\\nonexistent_dir_xyz123');
  assert.strictEqual(result.count, 0);
  assert.strictEqual(result.latestMtime, null);
  assert.strictEqual(result.latestTimestamp, null);
});

// ── renderMarkdown ──
test('renderMarkdown: 先頭行に件数が入る', () => {
  const result = {
    tasks: [
      { taskName: 'RedTask', state: 'Ready', lastRunTime: null, triggers: [], description: '' },
      { taskName: 'GreenTask', state: 'Disabled', lastRunTime: null, triggers: [], description: '' },
    ],
    scans: {
      RedTask: { fileOps: [{ line: 1, op: 'Move-Item', text: 'move' }], userPaths: ['Downloads'], hasLedger: false, hasExclusion: false },
      GreenTask: { fileOps: [], userPaths: [], hasLedger: false, hasExclusion: false },
    },
    classifications: {
      RedTask: { level: 'red', reasons: ['ファイル操作＋利用者パス（記録なし）'] },
      GreenTask: { level: 'green', reasons: [] },
    },
    counts: { red: 1, yellow: 0, green: 1, total: 2 },
  };
  const md = renderMarkdown(result);
  const firstLine = md.split('\n')[0];
  assert.match(firstLine, /赤 1.*黄 0.*緑 1.*取得タスク数 2/);
});

// ── main（--dry-run --no-inbox） ──
test('main: dry-run + no-inbox で3件の偽データ', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-main-'));
  const homeDir = path.join(tempDir, 'home');
  const outDir = path.join(tempDir, 'out');
  const pcLabelDir = path.join(homeDir, 'gb-offload');
  fs.mkdirSync(pcLabelDir, { recursive: true });
  fs.writeFileSync(path.join(pcLabelDir, 'pc-label.txt'), 'TestPC', 'utf8');

  const mockTasks = [
    { taskName: 'MoveTask', taskPath: '\\', state: 'Ready', lastRunTime: null, nextRunTime: null,
      lastTaskResult: 0, triggers: [], actions: [{ execute: 'powershell.exe', arguments: '-File "C:\\test.ps1"' }],
      description: '' },
    { taskName: 'GreenTask', taskPath: '\\', state: 'Disabled', lastRunTime: null, nextRunTime: null,
      lastTaskResult: 0, triggers: [], actions: [], description: '' },
    { taskName: 'LogTask', taskPath: '\\', state: 'Ready', lastRunTime: null, nextRunTime: null,
      lastTaskResult: 0, triggers: [], actions: [], description: '移管済み' },
  ];

  // PowerShell の代わりに JSON を返す execImpl
  const execImpl = mock.fn();
  execImpl.mock.mockImplementation((cmd, args, opts) => {
    // 最初の呼び出しでタスク一覧を返す
    return {
      status: 0,
      stdout: JSON.stringify(mockTasks),
      stderr: '',
      error: undefined,
      pid: 0,
    };
  });

  const stdoutLines = [];
  const stderrLines = [];

  const exitCode = await main([
    '--dry-run', '--no-inbox', '--out-dir', outDir, '--home', homeDir,
  ], {
    execImpl,
    readFile: () => '',
    stdout: (line) => stdoutLines.push(line),
    stderr: (line) => stderrLines.push(line),
  });

  assert.strictEqual(exitCode, 0, `exit code should be 0, stderr: ${stderrLines.join(', ')}`);
  // dry-run の出力に件数が含まれる
  const mdOutput = stdoutLines.join('\n');
  assert.match(mdOutput, /赤.*黄.*緑.*取得タスク数/);
  // dry-run ではファイルを書かない
  assert.ok(!fs.existsSync(path.join(outDir, 'automation-audit-TestPC.md')));
  assert.ok(!fs.existsSync(path.join(outDir, 'automation-audit-TestPC.json')));
});