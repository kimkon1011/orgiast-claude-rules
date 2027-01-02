import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { runNightlyHealth as realRunNightlyHealth, defaultRunTests, formatDate, extractFailCount, isFailureLine, extractHookToolPaths, nativePath, getPlatform, evaluateScheduledTaskHealth } from './nightly-health.mjs';

const runNightlyHealth = options => realRunNightlyHealth({ staleTaskHealth: async () => ({ anomalies: [] }), unattendedAudit: async () => ({ unresolved: [] }), stallScan: async () => ({ rows: [] }), diskErrors: async () => ({ status: 'ok', faults: [] }), ...options });

function createTempHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-health-test-'));
  fs.mkdirSync(path.join(home, '.claude', 'logs'), { recursive: true });
  return home;
}

function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup error
  }
}

test('defaultRunTests enforces the 15 minute hard timeout', async () => {
  let options;
  const result = await defaultRunTests((_exe, _args, received) => { options = received; return { status: null, error: Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }) }; });
  assert.equal(options.timeout, 15 * 60 * 1000);
  assert.equal(options.killSignal, 'SIGKILL');
  assert.equal(result.error.code, 'ETIMEDOUT');
});

test('test timeout becomes one anomaly and still writes the nightly cache', async () => {
  const home = createTempHome();
  try {
    const timeout = Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' });
    const result = await runNightlyHealth({ home, expectations: [], dryRun: true, runTests: async () => ({ status: null, stdout: '', stderr: '', error: timeout }) });
    assert.equal(result.anomalies.filter((item) => item.message === 'テスト実行が15分でタイムアウト').length, 1);
    const cache = JSON.parse(fs.readFileSync(path.join(home, '.claude', '.nightly-health-last.json'), 'utf8'));
    assert.equal(cache.anomalies.filter((item) => item.message === 'テスト実行が15分でタイムアウト').length, 1);
  } finally { removeDir(home); }
});

function createHookFixture() {
  const home = createTempHome();
  const roots = [path.join(home, 'checkout-a'), path.join(home, 'checkout-b')];
  for (const root of roots) fs.mkdirSync(path.join(root, '.git'), { recursive: true });
  return { home, roots };
}

function writeSettings(home, commands) {
  const settingsPath = path.join(home, '.claude', 'settings.json');
  fs.writeFileSync(settingsPath, JSON.stringify({ hooks: { SessionStart: commands.map((command) => ({ hooks: [{ command }] })) } }));
  return settingsPath;
}

function healthyTests() { return { status: 0, stdout: 'ok', stderr: '' }; }

test('auto-session の streak 検出を既存 anomaly 型へ追加する', async () => {
  const home = createTempHome();
  try {
    const result = await runNightlyHealth({
      home,
      expectations: [],
      dryRun: true,
      runTests: async () => healthyTests(),
      streakWatch: async () => ({
        detected: [{ jobKey: 'feedback:kimkon1011/app#13', message: '2 日連続失敗。判断してください' }],
        notified: [],
        suppressed: []
      })
    });
    assert.deepEqual(result.anomalies[0], {
      type: 'auto_session_streak',
      label: 'feedback:kimkon1011/app#13',
      message: '2 日連続失敗。判断してください',
      expectation: null
    });
  } finally { removeDir(home); }
});

test('scheduled task の起動拒否・時間超過・ログ未生成を判定する', () => {
  const now = new Date('2026-09-10T12:00:00.000Z');
  const expectation = { task: 'OrgiastNightlyBatch', maxRunHours: 5, label: '夜間バッチ' };
  const info = (overrides = {}) => ({
    taskName: expectation.task,
    state: 'Ready',
    lastRunTime: '2026-09-10T09:00:00.000Z',
    nextRunTime: null,
    lastTaskResult: 0,
    neverRun: false,
    ...overrides
  });
  const types = (taskInfo, options) => evaluateScheduledTaskHealth(expectation, taskInfo, { now, ...options }).map((item) => item.type);

  // 起動拒否 + ログが1行も動いていない（2026-09-10 の実状態）→ 原因付きで鳴る
  assert.deepEqual(types(info({ lastTaskResult: 2147946720 })), ['task_start_refused']);
  // 起動拒否の記録が残っていても、当日のログが動いていれば黙る（2026-09-13 の実状態＝誤検知させない）
  assert.deepEqual(types(info({ lastTaskResult: 2147946720 }), { logMtimeMs: now.getTime() }), []);
  // 拒否が36時間より前なら原因の断定はやめ、症状だけを報告する
  assert.deepEqual(types(info({ lastTaskResult: 2147946720, lastRunTime: '2026-09-08T23:00:00.000Z' })), ['task_started_no_log']);
  assert.deepEqual(types(info({ state: 'Running', lastRunTime: '2026-09-10T06:00:00.000Z' }), { logMtimeMs: now.getTime() }), ['task_overrun']);
  assert.deepEqual(types(info({ state: 'Running', lastRunTime: '2026-09-10T10:00:00.000Z' }), { logMtimeMs: now.getTime() }), []);
  // 多段アクションのタスクが正常完走（lastTaskResult=0）した場合、LastRunTime は最終アクションの
  // 開始時刻に更新されるため先頭アクションのログ最終書込より後ろになる。これは異常ではないので黙る
  // （2026-09-26 の実状態: 03:00:43 起動・全アクション正常終了なのに LastRunTime=03:37:57 で誤報した）
  assert.deepEqual(types(info(), { logMtimeMs: new Date('2026-09-10T08:00:00.000Z').getTime() }), []);
  // 完走の積極証拠が無い（lastTaskResult≠0）うえ、ログが LastRunTime から1行も動いていなければ鳴る
  assert.deepEqual(types(info({ lastTaskResult: 1 }), { logMtimeMs: new Date('2026-09-10T08:00:00.000Z').getTime() }), ['task_started_no_log']);
  // 実行中（267009）のままログが動かなくても鳴る（ハング起動の検知を弱めない）
  assert.deepEqual(types(info({ state: 'Running', lastTaskResult: 267009 }), { logMtimeMs: new Date('2026-09-10T08:00:00.000Z').getTime() }), ['task_started_no_log']);
  assert.deepEqual(types(info(), { logMtimeMs: new Date('2026-09-10T11:50:00.000Z').getTime() }), []);
  assert.deepEqual(types(info()), ['task_started_no_log']);
  assert.deepEqual(types(info({ lastRunTime: '2026-09-10T11:30:00.000Z' })), []);
  assert.deepEqual(evaluateScheduledTaskHealth({ task: expectation.task, label: expectation.label }, info(), { now }), []);
  assert.deepEqual(evaluateScheduledTaskHealth(expectation, null, { now }), []);
  assert.deepEqual(types(info({ lastRunTime: 'not-a-date' })), []);
  assert.deepEqual(types(info({ neverRun: true, lastRunTime: '1999-11-30T00:00:00.000Z' })), []);
});

test('異常ゼロなら notify が1度も呼ばれず ok:異常なし になる', async () => {
  const home = createTempHome();
  const expectations = [{ log: 'job1.log', maxAgeHours: 26, label: 'ジョブ1' }];
  
  const now = new Date();
  const logPath = path.join(home, '.claude', 'logs', 'job1.log');
  fs.writeFileSync(logPath, `${formatDate(now)} Safe line\n`, 'utf8');

  let notifyCalled = false;
  const result = await runNightlyHealth({
    home,
    now,
    expectations,
    runTests: async () => ({ status: 0, stdout: 'ok', stderr: '', allTestFiles: [] }),
    notify: async () => { notifyCalled = true; }
  });

  assert.equal(result.message, 'ok:異常なし');
  assert.equal(notifyCalled, false);
  assert.equal(result.exitCode, 0);

  removeDir(home);
});

test('scan: keywords のログに error 行があれば検知され、通知本文にそのラベルが含まれる', async () => {
  const home = createTempHome();
  const expectations = [{ log: 'job1.log', maxAgeHours: 26, label: 'ジョブ1', scan: 'keywords' }];
  
  const now = new Date();
  const logPath = path.join(home, '.claude', 'logs', 'job1.log');
  fs.writeFileSync(logPath, `${formatDate(now)} [ERROR] Something failed\n`, 'utf8');

  let notifiedText = '';
  const result = await runNightlyHealth({
    home,
    now,
    expectations,
    runTests: async () => ({ status: 0, stdout: 'ok', stderr: '', allTestFiles: [] }),
    notify: async (text) => { notifiedText = text; }
  });

  assert.match(notifiedText, /ジョブ1/);
  assert.match(notifiedText, /ERROR/);
  assert.equal(result.exitCode, 0);

  removeDir(home);
});

test('24時間より古い失敗行は拾わない（新しい行だけ拾う）', async () => {
  const home = createTempHome();
  const expectations = [{ log: 'job1.log', maxAgeHours: 26, label: 'ジョブ1', scan: 'keywords' }];
  
  const now = new Date('2026-09-05T12:00:00.000Z');
  const past25h = new Date(now.getTime() - 25 * 60 * 60 * 1000); // 25 hours ago
  const past2h = new Date(now.getTime() - 2 * 60 * 60 * 1000);   // 2 hours ago

  const logPath = path.join(home, '.claude', 'logs', 'job1.log');
  fs.writeFileSync(logPath, 
    `${formatDate(past25h)} Error in the past\n` +
    `${formatDate(past2h)} Exception: new failure\n`, 
    'utf8'
  );

  let notifiedText = '';
  await runNightlyHealth({
    home,
    now,
    expectations,
    runTests: async () => ({ status: 0, stdout: 'ok', stderr: '', allTestFiles: [] }),
    notify: async (text) => { notifiedText = text; }
  });

  assert.doesNotMatch(notifiedText, /Error in the past/);
  assert.match(notifiedText, /Exception: new failure/);

  removeDir(home);
});

test('期待リストのログが存在しなければ異常として報告される', async () => {
  const home = createTempHome();
  const expectations = [{ log: 'missing.log', maxAgeHours: 26, label: '欠損ジョブ' }];
  
  const now = new Date();
  let notifiedText = '';
  await runNightlyHealth({
    home,
    now,
    expectations,
    runTests: async () => ({ status: 0, stdout: 'ok', stderr: '', allTestFiles: [] }),
    notify: async (text) => { notifiedText = text; }
  });

  assert.match(notifiedText, /欠損ジョブ/);
  assert.match(notifiedText, /ログファイルが存在しません/);

  removeDir(home);
});

test('maxAgeHours を超えて更新されていないログが stale として報告される', async () => {
  const home = createTempHome();
  const expectations = [{ log: 'stale.log', maxAgeHours: 2, label: '遅延ジョブ' }];
  
  const now = new Date();
  const past3h = new Date(now.getTime() - 3 * 60 * 60 * 1000); // 3 hours ago

  const logPath = path.join(home, '.claude', 'logs', 'stale.log');
  fs.writeFileSync(logPath, `${formatDate(past3h)} Updated\n`, 'utf8');
  // Set mtime to 3 hours ago
  fs.utimesSync(logPath, past3h, past3h);

  let notifiedText = '';
  await runNightlyHealth({
    home,
    now,
    expectations,
    runTests: async () => ({ status: 0, stdout: 'ok', stderr: '', allTestFiles: [] }),
    notify: async (text) => { notifiedText = text; }
  });

  assert.match(notifiedText, /遅延ジョブ/);
  assert.match(notifiedText, /ログ更新が滞っています/);

  removeDir(home);
});

test('テストランナーが fail>0 を返したら異常として報告される', async () => {
  const home = createTempHome();
  const expectations = []; // No log checks
  
  const now = new Date();
  let notifiedText = '';
  await runNightlyHealth({
    home,
    now,
    expectations,
    runTests: async () => ({ status: 1, stdout: '✖ tools/some.test.mjs\n# fail 1', stderr: '', allTestFiles: ['tools/some.test.mjs'] }),
    notify: async (text) => { notifiedText = text; }
  });

  assert.match(notifiedText, /ローカルテスト/);
  assert.match(notifiedText, /テスト失敗/);
  assert.match(notifiedText, /tools\/some\.test\.mjs/);

  removeDir(home);
});

test('走査済みログはオフセットにより再通知しない', async () => {
  const home = createTempHome();
  const expectations = [{ log: 'job1.log', maxAgeHours: 26, label: 'ジョブ1', scan: 'keywords' }];
  
  const now1 = new Date('2026-09-05T12:00:00.000Z');
  const logPath = path.join(home, '.claude', 'logs', 'job1.log');
  fs.writeFileSync(logPath, `${formatDate(now1)} [ERROR] Something failed\n`, 'utf8');

  let notifyCount = 0;
  
  // 1st run - should notify
  const res1 = await runNightlyHealth({
    home,
    now: now1,
    expectations,
    runTests: async () => ({ status: 0, stdout: 'ok', stderr: '', allTestFiles: [] }),
    notify: async () => { notifyCount++; }
  });
  assert.equal(notifyCount, 1);
  assert.equal(res1.sent, true);

  // 2nd run - no newly appended bytes, so there is no anomaly to notify
  const now2 = new Date(now1.getTime() + 10 * 60 * 1000);
  const res2 = await runNightlyHealth({
    home,
    now: now2,
    expectations,
    runTests: async () => ({ status: 0, stdout: 'ok', stderr: '', allTestFiles: [] }),
    notify: async () => { notifyCount++; }
  });
  assert.equal(notifyCount, 1); // Not incremented
  assert.equal(res2.message, 'ok:異常なし');

  removeDir(home);
});

test('実ログのゼロ件カウンタと error=- は失敗扱いしない', () => {
  const successfulLines = [
    '[funnel-probe] https: ok=true status=200 ms=60 error=-',
    '✅ 自動セッション 2026-09-02 38/38 完走（成功38 / timeout0 / 失敗0）',
    'Discord webhook health: alive=4 dead=0 error=0',
    'checks: fail=0 NG: 0'
  ];
  for (const line of successfulLines) assert.equal(isFailureLine(line), false, line);
});

test('git の同期出力は失敗扱いせず、通常の error 行は検知する', () => {
  const syncLines = [
    'HEAD is now at 975b87d feat(nightly): 夜間ジョブの失敗検知と朝の推奨アクション作り置きを追加 (#261)',
    'From https://github.com/kimkon1011/orgiast-claude-rules',
    '  From git@github.com:kimkon1011/orgiast-claude-rules',
    ' * branch            main       -> FETCH_HEAD',
    'Already up to date.',
    'Updating 1234567..89abcde',
    'Fast-forward',
    '[2026-09-05 12:00:00] HEAD is now at 975b87d feat(nightly): 夜間ジョブの失敗検知と朝の推奨アクション作り置きを追加 (#261)',
    '[2026-09-05 12:00:00] [booth-feedback-intake] HEAD is now at 975b87d feat(nightly): 夜間ジョブの失敗検知と…',
    '2026-09-05 12:00:00 From https://github.com/kimkon1011/orgiast-claude-rules'
  ];
  for (const line of syncLines) assert.equal(isFailureLine(line), false, line);
  assert.equal(isFailureLine('通常ログ error: 接続に失敗しました'), true);
  assert.equal(isFailureLine('[2026-09-05 12:00:00] 通常ログ error: 接続に失敗しました'), true);
});

test('Windows 形式パスは win32 では維持し linux で WSL パスへ変換する', () => {
  const windowsPath = 'C:\\Users\\uers\\repo\\tools\\hook.mjs';
  assert.equal(nativePath(windowsPath, 'win32'), windowsPath);
  assert.equal(nativePath(windowsPath, 'linux'), '/mnt/c/Users/uers/repo/tools/hook.mjs');
  // デフォルトのプラットフォーム (getPlatform()) を使った検証を追加
  assert.equal(nativePath(windowsPath), nativePath(windowsPath, getPlatform()));
});

test('/ サマリ / 行は失敗を含んでも除外する', () => {
  assert.equal(isFailureLine('2026-09-05 / サマリ / step1 NG: failed'), false);
});

test('robocopy の列挙行はファイル名に error を含んでも失敗扱いしない', () => {
  // 2026-10-13 実測: Drive バックアップの robocopy /MIR 出力に含まれる *EXTRA File 行を
  // ファイル名の "error" で誤検知し、正常終了したバックアップが夜間ジョブ異常として通知された。
  const robocopyLines = [
    '\t  *EXTRA File \t\t    1532\tC:\\Users\\uers\\AppData\\Local\\claude-backup-staging\\.claude\\repo-backups\\tools.bak-2026-10-09\\nightly-batch-error-detail.test.mjs',
    '\t  *EXTRA File \t\t     790\tC:\\Users\\uers\\AppData\\Local\\claude-backup-staging\\.claude\\repo-backups\\lib\\redact.test.mjs',
    '\t  *EXTRA Dir        -1\tC:\\Users\\uers\\AppData\\Local\\claude-backup-staging\\.claude\\repo-backups\\tools.bak-2026-10-09\\lib\\internal-audit\\',
    '\t   New File  \t\t     257\tC:\\Users\\uers\\AppData\\Local\\claude-backup-staging\\.claude\\lib\\error-detail.mjs',
    '\t   Newer     \t\t    4910\tC:\\Users\\uers\\AppData\\Local\\claude-backup-staging\\.claude\\lib\\leak-search.mjs',
    '\t   Same      \t\t     189\tC:\\Users\\uers\\AppData\\Local\\claude-backup-staging\\.claude\\session-purpose\\error.json'
  ];
  for (const line of robocopyLines) assert.equal(isFailureLine(line), false, line);
  // 実際の失敗行（バックアップ script の ERROR 行）は引き続き検知する。
  assert.equal(isFailureLine('2026-10-13T03:40:00+09:00 ERROR failed reason=read-back 不合格'), true);
});

test('前回オフセット以降に追記された行だけを検知する', async () => {
  const home = createTempHome();
  const logPath = path.join(home, '.claude', 'logs', 'append.log');
  fs.writeFileSync(logPath, 'ERROR old failure\n', 'utf8');
  fs.writeFileSync(path.join(home, '.claude', '.nightly-health-offsets.json'), JSON.stringify({
    'append.log': { size: fs.statSync(logPath).size, at: new Date().toISOString() }
  }));
  fs.appendFileSync(logPath, 'ERROR new failure\n', 'utf8');
  let text = '';
  await runNightlyHealth({ home, expectations: [{ log: 'append.log', maxAgeHours: 26, label: '追記', scan: 'keywords' }], runTests: async () => ({ status: 0 }), notify: async (value) => { text = value; } });
  assert.doesNotMatch(text, /old failure/);
  assert.match(text, /new failure/);
  removeDir(home);
});

test('ファイル縮小時は末尾から読み直す', async () => {
  const home = createTempHome();
  const logPath = path.join(home, '.claude', 'logs', 'rotated.log');
  fs.writeFileSync(logPath, 'ERROR after rotation\n', 'utf8');
  fs.writeFileSync(path.join(home, '.claude', '.nightly-health-offsets.json'), JSON.stringify({
    'rotated.log': { size: 9999, at: new Date().toISOString() }
  }));
  let text = '';
  await runNightlyHealth({ home, expectations: [{ log: 'rotated.log', maxAgeHours: 26, label: 'ローテート', scan: 'keywords' }], runTests: async () => ({ status: 0 }), notify: async (value) => { text = value; } });
  assert.match(text, /after rotation/);
  removeDir(home);
});

test('初回は末尾200行だけを走査する', async () => {
  const home = createTempHome();
  const lines = ['ERROR outside tail', ...Array.from({ length: 200 }, (_, index) => `safe ${index}`), 'ERROR inside tail'];
  fs.writeFileSync(path.join(home, '.claude', 'logs', 'long.log'), `${lines.join('\n')}\n`, 'utf8');
  let text = '';
  await runNightlyHealth({ home, expectations: [{ log: 'long.log', maxAgeHours: 26, label: '長文', scan: 'keywords' }], runTests: async () => ({ status: 0 }), notify: async (value) => { text = value; } });
  assert.doesNotMatch(text, /outside tail/);
  assert.match(text, /inside tail/);
  removeDir(home);
});

test('--dry-run ではオフセットを更新しない', async () => {
  const home = createTempHome();
  fs.writeFileSync(path.join(home, '.claude', 'logs', 'job.log'), 'ERROR visible\n', 'utf8');
  const offsetsPath = path.join(home, '.claude', '.nightly-health-offsets.json');
  await runNightlyHealth({ home, expectations: [], dryRun: true, runTests: async () => ({ status: 0 }) });
  assert.equal(fs.existsSync(offsetsPath), false);
  removeDir(home);
});

test('scan 省略時は stale-only になり散文の失敗語を検知しない', async () => {
  const home = createTempHome();
  const logPath = path.join(home, '.claude', 'logs', 'prose.log');
  fs.writeFileSync(logPath,
    '**書き込みに失敗しても既存処理を止めない（warn のみ）**\n' +
    '## 調査結果 Issue #7「領収書アップロード失敗」は**コード修正不要**でした\n');
  const result = await runNightlyHealth({
    home,
    expectations: [{ log: 'prose.log', maxAgeHours: 26, label: '散文' }],
    runTests: async () => ({ status: 0 }),
    notify: async () => { assert.fail('通知されるべきではない'); }
  });
  assert.equal(result.message, 'ok:異常なし');
  removeDir(home);
});

test('期待リストにないログは本文を読まず未登録のログを1行だけ付ける', async () => {
  const home = createTempHome();
  fs.writeFileSync(path.join(home, '.claude', 'logs', 'unknown.log'), 'ERROR should not be read\n');
  // 未登録ログは注記であって異常ではないので、本物の異常(登録済みログの失敗)を1件添えて通知経路に乗せる。
  fs.writeFileSync(path.join(home, '.claude', 'logs', 'job1.log'), 'ERROR 本物の失敗\n');
  const expectations = [{ log: 'job1.log', maxAgeHours: 26, label: 'ジョブ1', scan: 'keywords' }];
  let text = '';
  await runNightlyHealth({ home, expectations, runTests: async () => ({ status: 0 }), notify: async (value) => { text = value; } });
  assert.doesNotMatch(text, /should not be read/);
  assert.equal((text.match(/未登録のログ/g) || []).length, 1);
  assert.match(text, /unknown\.log/);
  removeDir(home);
});

test('未登録ログが0件なら未登録のログ行を付けない', async () => {
  const home = createTempHome();
  const result = await runNightlyHealth({ home, expectations: [], dryRun: true, runTests: async () => ({ status: 0 }) });
  assert.doesNotMatch(result.message, /未登録のログ/);
  removeDir(home);
});

test('pattern は最新の日付付きログ1件だけを人間向けラベルで走査する', async () => {
  const home = createTempHome();
  const logsDir = path.join(home, '.claude', 'logs');
  const files = ['nightly-batch-2026-09-03.log', 'nightly-batch-2026-09-04.log', 'nightly-batch-2026-09-05.log'];
  files.forEach((file, index) => {
    const filePath = path.join(logsDir, file);
    fs.writeFileSync(filePath, `NG: day-${index + 3}\n`);
    const mtime = new Date(`2026-09-0${index + 3}T12:00:00Z`);
    fs.utimesSync(filePath, mtime, mtime);
  });
  let text = '';
  await runNightlyHealth({
    home,
    now: new Date('2026-09-05T13:00:00Z'),
    expectations: [{ pattern: '^nightly-batch-\\d{4}-\\d{2}-\\d{2}\\.log$', maxAgeHours: 26, label: '夜間バッチ(日次)', scan: 'keywords' }],
    runTests: async () => ({ status: 0 }),
    notify: async (value) => { text = value; }
  });
  assert.match(text, /夜間バッチ\(日次\).*day-5/);
  assert.doesNotMatch(text, /day-[34]/);
  assert.doesNotMatch(text, /未登録のログ/);
  removeDir(home);
});

test('pattern に一致するログがなければ存在しないと報告する', async () => {
  const home = createTempHome();
  let text = '';
  await runNightlyHealth({
    home,
    expectations: [{ pattern: '^daily-\\d{4}-\\d{2}-\\d{2}\\.log$', maxAgeHours: 26, label: '日次ログ', scan: 'keywords' }],
    runTests: async () => ({ status: 0 }),
    notify: async (value) => { text = value; }
  });
  assert.match(text, /日次ログ: ログファイルが存在しません/);
  removeDir(home);
});

test('baseline の既知失敗を本文から除き抑制件数を示し、未知失敗だけ通知する', async () => {
  const home = createTempHome();
  const baselinePath = path.join(home, 'baseline.json');
  fs.writeFileSync(baselinePath, JSON.stringify({ failing: ['known failure'], recordedAt: new Date().toISOString() }));
  let text = '';
  await runNightlyHealth({
    home,
    expectations: [],
    baselinePath,
    runTests: async () => ({ status: 1, stdout: 'not ok 1 - known failure\nnot ok 2 - new failure\nℹ fail 2' }),
    notify: async (value) => { text = value; }
  });
  assert.doesNotMatch(text, /テスト失敗: known failure/);
  assert.match(text, /テスト失敗: new failure/);
  assert.match(text, /既知の赤 1件は baseline により抑制/);
  removeDir(home);
});

test('--update-baseline のときだけ現状の失敗名で baseline を上書きする', async () => {
  const home = createTempHome();
  const baselinePath = path.join(home, 'baseline.json');
  await runNightlyHealth({
    home,
    expectations: [],
    baselinePath,
    updateBaseline: true,
    runTests: async () => ({ status: 1, stdout: 'not ok 1 - current failure\n# fail 1' }),
    notify: async () => {}
  });
  assert.deepEqual(JSON.parse(fs.readFileSync(baselinePath, 'utf8')).failing, ['current failure']);
  removeDir(home);
});

test('異常13件では本文を12件に制限し残数を示す', async () => {
  const home = createTempHome();
  const failures = Array.from({ length: 13 }, (_, index) => `not ok ${index + 1} - failure ${index + 1}`).join('\n');
  let text = '';
  await runNightlyHealth({
    home,
    expectations: [],
    baselinePath: path.join(home, 'missing-baseline.json'),
    runTests: async () => ({ status: 1, stdout: `${failures}\nℹ fail 13` }),
    notify: async (value) => { text = value; }
  });
  assert.equal((text.match(/^- ローカルテスト:/gm) || []).length, 12);
  assert.match(text, /…ほか 1件/);
  removeDir(home);
});

test('ℹ fail 10 形式から失敗件数を抽出する', () => {
  assert.equal(extractFailCount('ℹ tests 1230\nℹ pass 1219\nℹ fail 10'), 10);
});

test('通知が例外を投げたら exit code 相当が 1 になる', async () => {
  const home = createTempHome();
  const expectations = [{ log: 'missing.log', maxAgeHours: 26, label: '欠損ジョブ' }];
  
  const now = new Date();
  const originalError = console.error;
  console.error = () => {}; // Suppress expected console.error output

  try {
    const result = await runNightlyHealth({
      home,
      now,
      expectations,
      runTests: async () => ({ status: 0, stdout: 'ok', stderr: '', allTestFiles: [] }),
      notify: async () => { throw new Error('Network failure'); }
    });

    assert.equal(result.exitCode, 1);
    assert.ok(result.error);
  } finally {
    console.error = originalError;
  }

  removeDir(home);
});

test('--prime は通知せずオフセットと state を記録する', async () => {
  const home = createTempHome();
  const logs = path.join(home, '.claude', 'logs');
  fs.writeFileSync(path.join(logs, 'job1.log'), 'error: 何かに失敗しました\n');
  const expectations = [{ log: 'job1.log', maxAgeHours: 26, label: 'ジョブ1', scan: 'keywords' }];
  let notified = 0;
  try {
    const result = await runNightlyHealth({
      home, expectations, prime: true,
      notify: async () => { notified += 1; },
      runTests: async () => ({ status: 0 }),
    });
    assert.equal(notified, 0, 'prime では通知しない');
    assert.equal(result.primed, true);
    assert.ok(result.anomalies.length >= 1, '検知自体は行う');
    const offsets = JSON.parse(fs.readFileSync(path.join(home, '.claude', '.nightly-health-offsets.json'), 'utf8'));
    assert.ok(offsets['job1.log'], 'オフセットが記録される');
    const state = JSON.parse(fs.readFileSync(path.join(home, '.claude', '.nightly-health-state.json'), 'utf8'));
    assert.ok(state.hash && state.sentAt, 'state が記録される');
  } finally { removeDir(home); }
});

test('--prime の直後は追記が無いので異常ゼロになり通知しない', async () => {
  const home = createTempHome();
  const logs = path.join(home, '.claude', 'logs');
  fs.writeFileSync(path.join(logs, 'job1.log'), 'error: 何かに失敗しました\n');
  const expectations = [{ log: 'job1.log', maxAgeHours: 26, label: 'ジョブ1', scan: 'keywords' }];
  let notified = 0;
  try {
    await runNightlyHealth({ home, expectations, prime: true, notify: async () => { notified += 1; }, runTests: async () => ({ status: 0 }) });
    fs.writeFileSync(path.join(logs, 'job1.log'), 'error: 何かに失敗しました\n');
    const second = await runNightlyHealth({ home, expectations, notify: async () => { notified += 1; }, runTests: async () => ({ status: 0 }) });
    assert.equal(notified, 0, 'prime 済みの行は再検知しないので通知しない');
    assert.equal(second.anomalies.length, 0, '追記が無ければ異常ゼロ');
    // 追記されたら今度こそ通知する（prime が検知そのものを殺していないことの確認）
    fs.appendFileSync(path.join(logs, 'job1.log'), 'error: 新しい失敗\n');
    const third = await runNightlyHealth({ home, expectations, notify: async () => { notified += 1; }, runTests: async () => ({ status: 0 }) });
    assert.equal(third.anomalies.length, 1, '新しい追記は検知する');
    assert.equal(notified, 1, '新しい異常は通知される');
  } finally { removeDir(home); }
});

test('未登録ログや baseline 抑制だけでは通知しない（平穏な夜は無音）', async () => {
  const home = createTempHome();
  const logs = path.join(home, '.claude', 'logs');
  fs.writeFileSync(path.join(logs, 'job1.log'), '正常に完了しました\n');
  fs.writeFileSync(path.join(logs, '未登録.log'), '何か\n');
  const expectations = [{ log: 'job1.log', maxAgeHours: 26, label: 'ジョブ1', scan: 'keywords' }];
  let notified = 0;
  try {
    const result = await runNightlyHealth({
      home, expectations,
      notify: async () => { notified += 1; },
      runTests: async () => ({ status: 0 }),
    });
    assert.equal(result.anomalies.length, 0);
    assert.equal(notified, 0, '未登録ログがあっても異常ゼロなら通知しない');
    assert.match(result.message, /ok:異常なし/);
  } finally { removeDir(home); }
});

test('全フックから node の mjs と PowerShell -File の ps1 絶対パスを抽出する', () => {
  const settings = { hooks: {
    SessionStart: [{ hooks: [{ command: 'node "/work/a.mjs" --fix' }] }],
    PreToolUse: [{ hooks: [{ command: 'powershell.exe -File "C:\\work\\b.ps1" -Quiet' }] }],
    Stop: [{ hooks: [{ command: 'node "/work/ignored.js"' }] }]
  } };
  assert.deepEqual(extractHookToolPaths(settings), ['/work/a.mjs', 'C:\\work\\b.ps1']);
});

test('複数チェックアウトのフックをルートごとにまとめて判定する', async () => {
  const { home, roots } = createHookFixture();
  try {
    const files = roots.map((root, index) => path.join(root, 'tools', `hook-${index}.mjs`));
    files.forEach((file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'local'); });
    const settingsPath = writeSettings(home, files.map((file) => `node "${file}"`));
    const fetchCwds = [];
    const result = await runNightlyHealth({ home, settingsPath, expectations: [], dryRun: true, runTests: async () => healthyTests(),
      gitImpl: async (args, options) => {
        if (args[0] === 'fetch') { fetchCwds.push(options.cwd); return { status: 0 }; }
        if (args[0] === 'rev-list') return { status: 0, stdout: '3\n' };
        return { status: 0, stdout: 'main' };
      }
    });
    assert.deepEqual(fetchCwds.sort(), [...roots].sort());
    assert.equal(result.anomalies.filter((item) => item.label === 'フック版ずれ').length, 2);
  } finally { removeDir(home); }
});

test('不一致ファイルをチェックアウトごとに1 anomalyへまとめ名前は最大5件にする', async () => {
  const { home, roots: [root] } = createHookFixture();
  try {
    const files = Array.from({ length: 7 }, (_, index) => path.join(root, 'tools', `hook-${index}.mjs`));
    files.forEach((file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'local'); });
    const settingsPath = writeSettings(home, files.map((file) => `node "${file}"`));
    const result = await runNightlyHealth({ home, settingsPath, expectations: [], dryRun: true, runTests: async () => healthyTests(),
      gitImpl: async (args) => args[0] === 'rev-list' ? { status: 0, stdout: '68' } : args[0] === 'show' ? { status: 0, stdout: 'main' } : { status: 0 }
    });
    const drift = result.anomalies.filter((item) => item.label === 'フック版ずれ');
    assert.equal(drift.length, 1);
    assert.match(drift[0].message, /68 コミット遅れ \/ フック実行ファイル 7件/);
    assert.equal((drift[0].message.match(/hook-\d\.mjs/g) || []).length, 5);
  } finally { removeDir(home); }
});

test('内容が一致すれば100コミット遅れでも報告しない', async () => {
  const { home, roots: [root] } = createHookFixture();
  try {
    const file = path.join(root, 'hook.mjs'); fs.writeFileSync(file, 'same');
    const settingsPath = writeSettings(home, [`node "${file}"`]);
    const result = await runNightlyHealth({ home, settingsPath, expectations: [], dryRun: true, runTests: async () => healthyTests(),
      gitImpl: async (args) => args[0] === 'rev-list' ? { status: 0, stdout: '100' } : args[0] === 'show' ? { status: 0, stdout: 'same' } : { status: 0 }
    });
    assert.equal(result.anomalies.length, 0);
  } finally { removeDir(home); }
});

test('origin/main に存在しないフックファイルは不一致に数えない', async () => {
  const { home, roots: [root] } = createHookFixture();
  try {
    const file = path.join(root, 'new-hook.mjs'); fs.writeFileSync(file, 'new');
    const settingsPath = writeSettings(home, [`node "${file}"`]);
    const result = await runNightlyHealth({ home, settingsPath, expectations: [], dryRun: true, runTests: async () => healthyTests(),
      gitImpl: async (args) => args[0] === 'rev-list' ? { status: 0, stdout: '5' } : args[0] === 'show' ? { status: 128, stderr: 'not in main' } : { status: 0 }
    });
    assert.equal(result.anomalies.length, 0);
  } finally { removeDir(home); }
});

test('git fetch 失敗は理由を1行出してチェックアウト判定を異常なしでスキップする', async () => {
  const { home, roots: [root] } = createHookFixture();
  const originalLog = console.log;
  const lines = [];
  try {
    const file = path.join(root, 'hook.mjs'); fs.writeFileSync(file, 'local');
    const settingsPath = writeSettings(home, [`node "${file}"`]);
    console.log = (value) => { lines.push(String(value)); };
    const result = await runNightlyHealth({ home, settingsPath, expectations: [], dryRun: true, runTests: async () => healthyTests(),
      gitImpl: async () => ({ status: 1, stderr: 'offline now' })
    });
    assert.equal(result.anomalies.length, 0);
    assert.equal(lines.filter((line) => /フック版ずれ判定をスキップ.*offline now/.test(line)).length, 1);
  } finally { console.log = originalLog; removeDir(home); }
});

test('settings.json が読めないかフックが無ければ git を呼ばず何も報告しない', async () => {
  const home = createTempHome();
  try {
    let gitCalls = 0;
    const common = { home, expectations: [], dryRun: true, runTests: async () => healthyTests(), gitImpl: async () => { gitCalls++; return { status: 0 }; } };
    const missing = await runNightlyHealth({ ...common, settingsPath: path.join(home, 'missing.json') });
    const noHooksPath = path.join(home, 'settings.json'); fs.writeFileSync(noHooksPath, '{}');
    const noHooks = await runNightlyHealth({ ...common, settingsPath: noHooksPath });
    assert.equal(missing.anomalies.length + noHooks.anomalies.length, 0);
    assert.equal(gitCalls, 0);
  } finally { removeDir(home); }
});

test('booth feedback uses the registered Intake task name', async () => {
  const expectations = JSON.parse(fs.readFileSync(new URL('./nightly-health-expectations.json', import.meta.url), 'utf8'));
  const booth = expectations.find((entry) => entry.log === 'booth-feedback-intake.log');
  assert.equal(booth.task, 'OrgiastBoothFeedbackIntake');
  assert.equal(expectations.some((entry) => entry.task === 'OrgiastBoothFeedback'), false);
});

test('毎日09:00実行の feedback-nag.log は翌朝のヘルスで stale 誤検知しない', async () => {
  const expectations = JSON.parse(fs.readFileSync(new URL('./nightly-health-expectations.json', import.meta.url), 'utf8'));
  const nag = expectations.filter((entry) => entry.log === 'feedback-nag.log');
  assert.equal(nag.length, 1);
  // OrgiastFeedbackNag は毎日09:00の1回だけで、-RepetitionInterval を持たない。
  // 3時間の陳腐化許容は funnel-probe / plaud-to-tldv のような毎時繰り返しジョブ用で、
  // 日次ジョブに当てると 12:00 以降に毎日必ず stale になる（2026-10-11 実害）。
  const register = fs.readFileSync(new URL('./register-feedback-nag-task.ps1', import.meta.url), 'utf8');
  assert.match(register, /-Daily\b/);
  assert.doesNotMatch(register, /-RepetitionInterval\b/);
  assert.ok(nag[0].maxAgeHours >= 24, `日次実行のため maxAgeHours は24以上が必要（現在: ${nag[0].maxAgeHours}）`);

  const home = createTempHome();
  try {
    const now = new Date('2026-10-12T07:00:00+09:00');     // 翌朝のヘルス実行（前日09:00から22時間後）
    const lastRun = new Date('2026-10-11T09:00:14+09:00'); // 直前の成功実行
    const logPath = path.join(home, '.claude', 'logs', 'feedback-nag.log');
    fs.writeFileSync(logPath, `${formatDate(lastRun)} 10 件を送信\n`, 'utf8');
    fs.utimesSync(logPath, lastRun, lastRun);

    const result = await runNightlyHealth({
      home, now, expectations: nag,
      runTests: healthyTests, notify: async () => {}
    });
    assert.equal(result.anomalies.filter((item) => item.type === 'stale').length, 0);
  } finally { removeDir(home); }
});

function createStreakFixture(home) {
  const runsDir = path.join(home, '.claude', 'auto-session', 'runs');
  fs.mkdirSync(runsDir, { recursive: true });
  for (const day of ['17', '18']) {
    const stem = `2026-09-${day}-feedback-app-13`;
    const summaryFile = path.join(runsDir, `${stem}.summary.md`);
    fs.writeFileSync(summaryFile, '');
    fs.writeFileSync(path.join(runsDir, `${stem}.json`), JSON.stringify({
      source: 'feedback', issue: { repo: 'kimkon1011/app', number: 13 },
      startedAt: `2026-09-${day}T03:00:00Z`, status: 'failure', exitCode: 1,
      summary: '', summaryFile, stderr: 'integration failure'
    }));
  }
}

test('streak 専用 DM は1回だけ送り、通常通知は他の anomaly のみ送る', async (t) => {
  const home = createTempHome(); t.after(() => removeDir(home));
  createStreakFixture(home);
  const messages = []; const dms = [];
  const opts = {
    home, now: new Date('2026-09-19T03:00:00Z'),
    expectations: [{ log: 'missing.log', label: '別ジョブ', maxAgeHours: 26 }],
    runTests: async () => healthyTests(),
    streakNotifyImpl: async (text) => { dms.push(text); },
    notify: async (text) => { messages.push(text); }
  };
  await runNightlyHealth(opts);
  const second = await runNightlyHealth(opts);
  assert.equal(dms.length, 1); assert.equal(messages.length, 1);
  assert.match(dms[0], /2 日連続失敗/);
  assert.match(messages[0], /別ジョブ/); assert.doesNotMatch(messages[0], /feedback:|integration failure/);
  assert.equal(second.anomalies.filter((a) => a.type === 'auto_session_streak').length, 1);
  const cache = JSON.parse(fs.readFileSync(path.join(home, '.claude', '.nightly-health-last.json')));
  assert.ok(cache.anomalies.some((a) => a.type === 'auto_session_streak'));
});

test('streak のみなら通常通知を呼ばず anomaly は返す', async (t) => {
  const home = createTempHome(); t.after(() => removeDir(home)); createStreakFixture(home);
  let dms = 0;
  const result = await runNightlyHealth({
    home, expectations: [], runTests: async () => healthyTests(),
    streakNotifyImpl: async () => { dms++; },
    notify: async () => { assert.fail('通常経路で二重通知してはいけない'); }
  });
  assert.equal(dms, 1); assert.equal(result.anomalies.length, 1);
  assert.equal(result.exitCode, 0);
});

test('dry-run と prime は実 watcher でも DM を送らず streak state を更新しない', async (t) => {
  for (const mode of ['dryRun', 'prime']) {
    const home = createTempHome(); t.after(() => removeDir(home)); createStreakFixture(home);
    const result = await runNightlyHealth({
      home, expectations: [], [mode]: true, runTests: async () => healthyTests(),
      streakNotifyImpl: async () => { assert.fail(`${mode} で DM を送信`); },
      notify: async () => { assert.fail(`${mode} で通常通知を送信`); }
    });
    assert.equal(result.anomalies.length, 1);
    assert.equal(fs.existsSync(path.join(home, '.claude/auto-session/streak-watch-state.json')), false);
  }
});

test('DM 失敗でも検出したジョブと他の監視結果を失わず通常経路で通知障害を報告する', async (t) => {
  const home = createTempHome(); t.after(() => removeDir(home)); createStreakFixture(home);
  let message = '';
  const result = await runNightlyHealth({
    home, expectations: [{ log: 'missing.log', label: '別ジョブ', maxAgeHours: 26 }],
    runTests: async () => healthyTests(),
    streakNotifyImpl: async () => { throw new Error('DM offline'); },
    notify: async (text) => { message = text; }
  });
  assert.equal(result.anomalies.filter((a) => a.type === 'auto_session_streak').length, 2);
  assert.match(message, /DM 通知に失敗: DM offline/); assert.match(message, /別ジョブ/);
  assert.equal(fs.existsSync(path.join(home, '.claude/auto-session/streak-watch-state.json')), false);
});

test('GAS 週次監査は夜間経路から呼ばれ、prime/dry-run と notifier を引き継ぐ', async t => {
  const home = createTempHome(); t.after(() => removeDir(home));
  const notify = async () => { throw new Error('unexpected DM'); };
  let seen;
  await runNightlyHealth({ home, prime: true, expectations: [], notify,
    runTests: async () => healthyTests(), streakWatch: async () => ({ detected: [] }),
    gasDrift: async options => { seen = options; return { status: 'dry-run' }; },
  });
  assert.equal(seen.home, home); assert.equal(seen.dryRun, true); assert.equal(seen.notify, notify);
});

test('GAS 監査エラーを異常として残し、他の夜間チェックは継続する', async t => {
  const home = createTempHome(); t.after(() => removeDir(home)); let tested = false;
  const result = await runNightlyHealth({ home, dryRun: true, expectations: [],
    runTests: async () => { tested = true; return healthyTests(); },
    streakWatch: async () => ({ detected: [] }), gasDrift: async () => { throw new Error('pull failed'); },
  });
  assert.equal(tested, true); assert.equal(result.anomalies[0].type, 'gas_master_drift_error');
});

test('daily stall scan findings reach remediation input and suppress normal cooldowns', async () => {
  const home = createTempHome();
  try {
    let scanned = false;
    const result = await runNightlyHealth({ home, expectations: [], prime: true,
      runTests: async () => ({ status: 0, stdout: '# fail 0' }), gasDrift: async () => {}, convergenceWatch: async () => {}, streakWatch: async () => ({ detected: [] }),
      stallScan: async options => { scanned = options.save; return { rows: [
        { kind: 'watcher_dead', symptom: '監視停止', evidence: 'heartbeat=未作成', cause: '未登録', nextAction: '再登録' },
        { kind: 'cooldown', symptom: '利用待ち', remediate: false }
      ] }; }
    });
    assert.equal(scanned, true);
    assert.ok(result.anomalies.some(a => a.type === 'watcher_dead'));
    const input = JSON.parse(fs.readFileSync(path.join(home, '.claude', '.nightly-health-last.json'), 'utf8'));
    assert.ok(input.anomalies.some(a => a.type === 'watcher_dead'));
    assert.ok(!input.anomalies.some(a => a.type === 'cooldown'));
  } finally { removeDir(home); }
});

test('nightly audit passes prime/dry-run and saves unresolved in existing report', async t => {
  const home = createTempHome(); t.after(() => removeDir(home)); let seen;
  const result = await runNightlyHealth({ home, prime: true, expectations: [], runTests: async () => healthyTests(),
    unattendedAudit: async options => { seen = options; return { unresolved: [{ name: 'OrgiastTest', reason: 'missed' }] }; },
    stallScan: async () => ({ rows: [] }), gasDrift: async () => {}, convergenceWatch: async () => {}, streakWatch: async () => ({ detected: [] })
  });
  assert.equal(seen.dryRun, true); assert.equal(seen.home, home);
  assert.ok(result.anomalies.some(a => a.type === 'unattended_unresolved'));
  assert.match(fs.readFileSync(path.join(home, '.claude/.nightly-health-last.json'), 'utf8'), /OrgiastTest/);
});


test('stale task repair results use the existing nightly notification', async () => {
  const home = createTempHome();
  let sent;
  try {
    const result = await runNightlyHealth({ home, expectations: [], runTests: async () => healthyTests(),
      gasDrift: async () => {}, convergenceWatch: async () => {},
      streakWatch: async () => ({ detected: [] }),
      staleTaskHealth: async options => {
        assert.equal(options.dryRun, false);
        return { anomalies: [{ type: 'stale_task_paths', label: 'task paths', message: 'detected 1 repaired 1' }] };
      }, notify: async text => { sent = text; } });
    assert.equal(result.exitCode, 0);
    assert.match(sent, /detected 1 repaired 1/);
  } finally { removeDir(home); }
});

test('期限ジョブはログが新しくてもLastRunTimeが36時間超なら検出する', () => {
  const now = new Date('2026-11-05T12:00:00Z');
  const result = evaluateScheduledTaskHealth({ label:'期限追跡', maxRunHours:1, maxLastRunHours:36 }, { state:'Ready', lastTaskResult:0, lastRunTime:'2026-11-03T12:00:00Z' }, { now, logMtimeMs:now.getTime() });
  assert.ok(result.some(x => x.type === 'task_stale'));
});

test('disk fault なら異常が1件、ok なら0件、unknown なら disk_check_error', async () => {
  const base = () => ({ home: createTempHome(), expectations: [], dryRun: true, runTests: async () => ({ status: 0 }), gitImpl: async () => ({ status: 0 }), gasDrift: async () => {}, convergenceWatch: async () => {}, streakWatch: async () => ({ detected: [] }) });
  const options = base();
  try {
    const fault = await runNightlyHealth({ ...options, diskErrors: async () => ({ status: 'fault', faults: [{ disk: 0 }], detail: 'Harddisk0（D:） Event 7=1件' }) });
    assert.equal(fault.anomalies.filter(a => a.type === 'disk_hardware_error' && /Event 7=1件。決まり R-1686/.test(a.message)).length, 1);
    const ok = await runNightlyHealth({ ...base(), home: options.home });
    assert.equal(ok.anomalies.filter(a => a.type === 'disk_hardware_error' || a.type === 'disk_check_error').length, 0);
    const unknown = await runNightlyHealth({ ...base(), home: options.home, diskErrors: async () => ({ status: 'unknown', faults: [] }) });
    assert.equal(unknown.anomalies.filter(a => a.type === 'disk_check_error').length, 1);
    const thrown = await runNightlyHealth({ ...base(), home: options.home, diskErrors: async () => { throw new Error('wmi'); } });
    assert.equal(thrown.anomalies.filter(a => a.type === 'disk_check_error').length, 1);
  } finally { removeDir(options.home); }
});
