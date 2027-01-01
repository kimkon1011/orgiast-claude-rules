import { progressHome, notificationMocks } from './test-helpers/auto-progress-home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addCheck, isTimeOnlyCheck, main, startWhenDisabledWarning } from './auto-progress.mjs';
import { run as runWatch, resumeSession, MAX_RESUMES_PER_RUN, MAX_RESUMES, migrateTimeOnlyChecks, migrateLegacyAddChecks, TIME_ONLY_REASON, LEGACY_ADD_CHECK_REASON } from './auto-progress-watch.mjs';
import { ledgerFile, readLedger, writeLedger, applyPromise } from './auto-progress-ledger.mjs';
import { formatDigest, run as digest } from './auto-progress-digest.mjs';
import { addItem, listItems } from './kim-inbox.mjs';
const run = options => runWatch({ ...options, io: { ...notificationMocks, ...options.io } });

const now = Date.parse('2026-11-02T03:00:00Z');
function setup(t, extra = {}) {
  const home = progressHome('scheduled-start-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const options = { home, now, cwd: home, session: 'scheduled', label: '予約作業', deadline: '+24h', startWhen: 'exit 0', nextClaude: '成果物を作って検証する', ...extra };
  return { home, options };
}
const ioBase = { addKimInboxItem: (home, options) => addItem(home, { ...options, execImpl: async () => { throw Error('test: no forwarding'); } }), clock: () => now, sheetConfig: () => null, transcriptFiles: [], digest: async () => ({}),
  askLlm: () => assert.fail('予約中は停滞判定しない') };
test('自動再開が無効なら --start-when の登録時に注意を返し、有効なら黙る', () => {
  const disabled = startWhenDisabledWarning({ env: {}, policy: { enabled: false, eventResume: true } });
  assert.match(disabled, /--start-when の予約は開始条件を満たしてもセッションを起こしません/);
  assert.match(disabled, /--add-check/);
  assert.equal(startWhenDisabledWarning({ env: {}, policy: { enabled: true } }), '');
  assert.equal(startWhenDisabledWarning({ env: { ORGIAST_AUTO_RESUME: '1' }, policy: { enabled: false } }), '');
  // 設定ファイルを読めない場所（テスト用の写しなど）では何も言わない。実物の設定があるときはその値に従う。
  assert.equal(typeof startWhenDisabledWarning({ env: {} }), 'string');
});
test('時計だけの判定は拒否し、成果物の判定は許可する', t => {
  const { options } = setup(t);
  for (const check of [
    `node -e "process.exit(Date.now()>=Date.parse('2026-11-03T23:00:00+09:00')?0:1)"`,
    `node -e "process.exit(new Date().getTime()>123?0:1)"`,
    `powershell -Command "if ((Get-Date) -ge [datetime]'2026-11-03') { exit 0 } else { exit 1 }"`,
    `[ $(date +%s) -ge 123456 ]`,
  ]) {
    assert.equal(isTimeOnlyCheck(check), true, check);
    assert.throws(() => addCheck({ ...options, startWhen: undefined, check }), /時刻だけの check/);
  }
  for (const check of ['git ls-remote origin main', `node -e "process.exit(require('fs').existsSync('x')?0:1)"`, 'gh pr view 1 | grep -q MERGED',
    `node -e "process.exit(Date.now()>123 && require('fs').existsSync('x')?0:1)"`,
    `node -e "process.exit(Date.now()>Number(process.argv[1])?0:1)"`]) {
    assert.equal(isTimeOnlyCheck(check), false, check);
    assert.equal(addCheck({ ...options, startWhen: undefined, nextClaude: undefined, check, probe: () => ({ code: 1 }) }).status, 'open');
  }
});
test('旧時刻checkのopen行は達成扱いにせず開始予約へ変換する', async t => {
  const { home } = setup(t);
  const check = `node -e "process.exit(Date.now()>=Date.parse('2026-11-01')?0:1)"`;
  writeLedger(ledgerFile(home), [{ ts: new Date(now - 1000).toISOString(), sessionId: 'legacy-open', status: 'open',
    promise: '夜間作業', label: '夜間作業', cwd: home, deadlineAt: new Date(now + 86400000).toISOString(), check }]);
  let checks = 0;
  await run({ home, now, io: { ...ioBase, executeCheck: () => { checks++; return { code: 0, text: '達成を確認' }; } } });
  const row = readLedger(ledgerFile(home)).at(-1);
  assert.equal(checks, 0);
  assert.equal(row.status, 'scheduled');
  assert.equal(row.startWhen, check);
  assert.equal(row.check, undefined);
  assert.equal(row.reason, TIME_ONLY_REASON);
  assert.equal(listItems(home).filter(item => /誤って達成扱い/.test(item.text)).length, 1);
});
test('migrationは最新done時刻checkをappend-onlyで予約へ戻し冪等', async t => {
  const { home } = setup(t);
  const check = `node -e "process.exit(new Date().getTime()>123?0:1)"`;
  const done = { ts: new Date(now - 1000).toISOString(), sessionId: 'legacy-done', status: 'done', promise: '旧約束',
    label: '旧約束', cwd: home, deadlineAt: new Date(now - 500).toISOString(), check, checkResult: 'done', checkText: '達成を確認', doneAt: new Date(now - 500).toISOString() };
  writeLedger(ledgerFile(home), [done]);
  const messages = [];
  const io = { stdout: text => messages.push(text) };
  assert.equal((await migrateTimeOnlyChecks({ home, now, io })).appended, 1);
  assert.equal((await migrateTimeOnlyChecks({ home, now, io })).appended, 0);
  const rows = readLedger(ledgerFile(home));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], done);
  assert.equal(rows[1].status, 'scheduled');
  assert.equal(rows[1].startWhen, check);
  assert.equal(rows[1].reason, TIME_ONLY_REASON);
  assert.equal(messages.length, 1);
  assert.equal(listItems(home).filter(item => /旧約束/.test(item.text)).length, 1);
});
test('成果物checkは従来どおりexit 0でdoneになり通知にコマンドを含む', async t => {
  const { home } = setup(t);
  const check = `node -e "process.exit(require('fs').existsSync('x')?0:1)"`;
  fs.writeFileSync(path.join(home, 'x'), 'ok');
  addCheck({ home, now, cwd: home, session: 'artifact', check, label: '成果物', deadline: '+24h', allowMet: true,
    probe: () => ({ code: 0, text: 'ok' }) });
  await run({ home, now, io: { ...ioBase, executeCheck: () => ({ code: 0, text: '成果物あり' }) } });
  assert.equal(readLedger(ledgerFile(home)).at(-1).status, 'done');
  assert.match(listItems(home).at(-1).text, /確認コマンド: node -e/);
});
test('add-check + next-claude は完了判定として登録し、達成時に閉じる', async t => {
  const { home } = setup(t);
  const row = addCheck({ home, now, cwd: home, session: 'converted', check: 'artifact-ready', label: '待機後作業', deadline: '+24h', nextClaude: '続きを実行', probe: () => ({ code: 1 }) });
  assert.equal(row.status, 'open'); assert.equal(row.startWhen, undefined); assert.equal(row.check, 'artifact-ready');
  assert.equal(row.nextClaude, '続きを実行');
  assert.equal(row.registrationNotice, undefined);
  let resumes = 0;
  await run({ home, now, io: { ...ioBase, executeCheck: () => ({ code: 0 }), resume: async () => { resumes++; return { outcome: 'done', reason: '完了' }; } } });
  assert.equal(resumes, 0); assert.equal(readLedger(ledgerFile(home)).at(-1).status, 'done');
});
test('next-claude なしの add-check は従来どおり done で終了する', async t => {
  const { home } = setup(t);
  addCheck({ home, now, cwd: home, session: 'plain-check', check: 'artifact-ready', label: '完了確認', deadline: '+24h', probe: () => ({ code: 1 }) });
  await run({ home, now, io: { ...ioBase, executeCheck: () => ({ code: 0, text: '達成' }), resume: () => assert.fail('resume しない') } });
  assert.equal(readLedger(ledgerFile(home)).at(-1).status, 'done');
});
test('done の nextClaude 付き check を開始予約へ戻さない', async t => {
  const { home } = setup(t);
  const done = { ts: new Date(now - 1000).toISOString(), sessionId: 'legacy-add-check', status: 'done', promise: '旧作業', label: '旧作業', cwd: home, check: 'artifact-ready', nextClaude: '続きを実行' };
  writeLedger(ledgerFile(home), [done]);
  assert.equal((await migrateLegacyAddChecks({ home, now })).targets.length, 0);
  assert.deepEqual(readLedger(ledgerFile(home)), [done]);
});
test('予約登録とprobe、必須引数、Stop更新で予約を保持する', t => {
  const { options, home } = setup(t);
  assert.throws(() => addCheck({ ...options, nextClaude: '' }), /next-claude/);
  assert.throws(() => addCheck({ ...options, probe: () => ({ code: 2 }) }), /実行できません/);
  for (const code of [0, 1]) {
    const row = addCheck({ ...options, probe: r => { assert.equal(r.check, options.startWhen); return { code }; } });
    assert.equal(row.status, 'scheduled');
    assert.equal(row.nextClaude, options.nextClaude);
    const rows = applyPromise([row], { sessionId: row.sessionId, ts: new Date(now + 1).toISOString(), status: 'open', promise: '続きを実行' });
    assert.equal(rows[1].status, 'scheduled');
    assert.equal(rows[1].startWhen, row.startWhen);
  }
  const previous = process.env.ORGIAST_HOME;
  try {
    process.env.ORGIAST_HOME = home;
    assert.equal(main(['--start-when', 'exit 0', '--session', 'cli', '--label', 'CLI予約', '--deadline', '+24h', '--next-claude', '作業する']).status, 'scheduled');
  } finally { if (previous === undefined) delete process.env.ORGIAST_HOME; else process.env.ORGIAST_HOME = previous; }
});
test('開始条件未達は確認時刻と判定を更新し、条件達成だけでは完了しない', async t => {
  for (const code of [1, 0]) {
    const { options, home } = setup(t); const original = addCheck(options); let resumes = 0;
    await run({ home, now, io: { ...ioBase, executeCheck: () => ({ code }),
      resume: async (row, opts) => { resumes++; assert.equal(opts.reason, 'scheduled-start'); assert.equal(row.nextClaude, options.nextClaude);
        assert.equal(readLedger(ledgerFile(home))[0].status, 'starting'); assert.ok(readLedger(ledgerFile(home))[0].startedAt);
        return { outcome: 'progressed', reason: '着手した' }; },
      notifyOwner: () => assert.fail('条件達成だけでは通知しない') } });
    const row = readLedger(ledgerFile(home))[0];
    assert.equal(resumes, code === 0 ? 1 : 0);
    assert.equal(row.status, code === 0 ? 'open' : 'scheduled');
    if (code === 1) assert.deepEqual(row, { ...original, lastCheckedAt: new Date(now).toISOString(), checkResult: 'unmet' });
  }
});
test('deferredは回数を消費せず次回再試行、doneで完了通知は一度だけ', async t => {
  const { options, home } = setup(t); addCheck(options);
  let outcome = 'deferred', calls = 0; const notices = [];
  const io = { ...ioBase, executeCheck: () => ({ code: 0 }), resume: async () => { calls++; return { outcome, reason: outcome }; },
    notifyOwner: async (_owner, text) => { notices.push(text); return { delivered: 'dm' }; } };
  await run({ home, now, io });
  let row = readLedger(ledgerFile(home))[0];
  assert.equal(row.status, 'scheduled'); assert.equal(row.resumeCount, 0); assert.ok(row.resumeDeferredAt); assert.equal(notices.length, 0);
  const ask = listItems(home).find(item => item.source === 'auto-progress-ready-deferred');
  assert.equal(ask.kind, 'ask'); assert.equal(ask.priority, 'high');
  assert.match(ask.text, /条件は達成/); assert.doesNotMatch(ask.text, /未達/);
  outcome = 'done'; await run({ home, now, io }); await run({ home, now, io });
  row = readLedger(ledgerFile(home))[0];
  assert.equal(row.status, 'done'); assert.equal(calls, 2); assert.equal(notices.length, 1);
  assert.equal(listItems(home).filter(item => item.source === 'auto-progress-ready-deferred').length, 1);
  assert.equal(notices.filter(text => /完了/.test(text)).length, 1);
});
test('完了check併用は成果確認がexit 0のときだけdone', async t => {
  for (const code of [0, 1, 2]) {
    const { options, home } = setup(t, { check: 'artifact-check' }); addCheck(options); const notices = [];
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'kim@orgiast.jp' } }));
    await run({ home, now, io: { ...ioBase, executeCheck: row => ({ code: row.check === 'exit 0' ? 0 : code, text: '成果確認' }),
      resume: async () => ({ outcome: 'done', reason: '作成済み' }), notifyOwner: async (_, text) => { notices.push(text); return { delivered: 'dm' }; } } });
    assert.equal(readLedger(ledgerFile(home))[0].status, code === 0 ? 'done' : 'open');
    assert.equal(notices.filter(text => /完了/.test(text)).length, 0);
    assert.equal(listItems(home).filter(item => /check 達成/.test(item.text)).length, code === 0 ? 1 : 0);
    if (code === 0) assert.ok(readLedger(ledgerFile(home))[0].doneInboxVerifiedAt);
  }
});
test('needs_user / blocked / error と起動例外を記録する', async t => {
  for (const state of ['needs_user', 'blocked', 'error', 'throw']) {
    const { options, home } = setup(t); addCheck(options);
    await run({ home, now, io: { ...ioBase, executeCheck: () => ({ code: 0 }), resume: async () => {
      if (state === 'throw') throw Error('起動失敗'); return { outcome: state, nextKim: 'なし' };
    } } });
    const row = readLedger(ledgerFile(home))[0];
    assert.equal(row.status, state === 'needs_user' ? 'waiting_user' : 'scheduled');
    assert.equal(Boolean(row.startedAt), state === 'needs_user');
  }
});
test('dry-run・無人処理・時間予算では開始条件を実行しない', async t => {
  for (const mode of ['dry', 'unattended', 'budget']) {
    const { options, home } = setup(t); const row = addCheck(options);
    if (mode === 'unattended') writeLedger(ledgerFile(home), [{ ...row, cwd: path.join(home, '.claude', 'auto-session') }]);
    let clocks = 0;
    await run({ home, now, dryRun: mode === 'dry',
      io: { ...ioBase, clock: () => mode === 'budget' && clocks++ ? now + 24 * 60000 : now,
        executeCheck: () => assert.fail(mode), resume: () => assert.fail(mode) } });
    assert.equal(readLedger(ledgerFile(home))[0].status, 'scheduled');
  }
});
test('静穏時間（JST 01:00）でも開始条件を確かめ、満たせば着手する（夜間着手が主用途）', async t => {
  const { options, home } = setup(t); addCheck(options);
  const night = Date.parse('2026-11-02T16:00:00Z');
  let started = 0;
  await run({ home, now: night, io: { ...ioBase, clock: () => night,
    executeCheck: () => ({ code: 0, text: 'ok' }),
    resume: async () => { started++; return { outcome: 'progressed', state: 'progressed', reason: '着手' }; } } });
  assert.equal(started, 1);
  assert.equal(readLedger(ledgerFile(home)).at(-1).status, 'open');
});
test('期限超過の scheduled・starting・start_overdue は high ask を1件だけ残し expired にする', async t => {
  for (const status of ['scheduled', 'starting', 'start_overdue']) {
    const { options, home } = setup(t); const original = addCheck(options);
    writeLedger(ledgerFile(home), [{ ...original, status, startedAt: status === 'starting' ? options.now : '', checkText: '古川さんの返信本文' }]);
    const io = { ...ioBase, executeCheck: () => assert.fail('期限超過'), resume: () => assert.fail('期限超過') };
    for (let i = 0; i < 2; i++) await run({ home, now: now + 10 * 86400000, io });
    assert.equal(readLedger(ledgerFile(home))[0].status, 'expired');
    const asks = listItems(home).filter(item => item.source === 'auto-progress-start-expired');
    assert.equal(asks.length, 1); assert.equal(asks[0].kind, 'ask'); assert.equal(asks[0].priority, 'high');
    assert.match(asks[0].text, /期限切れ/); assert.match(asks[0].text, /古川さんの返信本文/);
  }
});
test('ready の再開失敗は本文付き ask を残し、再確認せず毎回再試行して2回で needs_user', async t => {
  const { options, home } = setup(t, { session: '9873da23-test' }); addCheck(options);
  let checks = 0, resumes = 0;
  const io = { ...ioBase, executeCheck: () => { checks++; return { code: 0, text: '古川さんの返信本文' + 'あ'.repeat(700) }; },
    resume: async () => { resumes++; return { outcome: 'deferred', reason: 'codex-do exit 1' }; } };
  await run({ home, now, io });
  const ask = listItems(home).find(item => item.source === 'auto-progress-ready-deferred');
  assert.equal(ask.kind, 'ask'); assert.equal(ask.priority, 'high');
  assert.match(ask.text, /いまの状態: 条件は達成/); assert.match(ask.text, /セッション 9873da23/);
  assert.match(ask.text, /古川さんの返信本文/); assert.doesNotMatch(ask.text, /未達/);
  assert.equal(ask.text.split('確認結果: ')[1].split('\n')[0].length, 600);
  assert.equal(readLedger(ledgerFile(home))[0].status, 'scheduled');
  await run({ home, now: now + 1000, io });
  assert.equal(readLedger(ledgerFile(home))[0].status, 'needs_user');
  await run({ home, now: now + 2000, io });
  assert.equal(checks, 1); assert.equal(resumes, 2);
  assert.equal(listItems(home).filter(item => item.source === 'auto-progress-ready-deferred').length, 1);
});
test('巡回あたりの起動上限を予約にも適用する', async t => {
  const { options, home } = setup(t);
  for (let i = 0; i < MAX_RESUMES_PER_RUN + 1; i++) addCheck({ ...options, session: `s${i}` });
  let calls = 0;
  await run({ home, now, io: { ...ioBase, executeCheck: () => ({ code: 0 }), resume: async () => { calls++; return { outcome: 'progressed' }; } } });
  assert.equal(calls, MAX_RESUMES_PER_RUN);
});
test('resumeSessionは予約冒頭とnextClaudeを実際のプロンプトに渡す', async t => {
  const { options, home } = setup(t); const row = addCheck(options);
  await resumeSession(row, { home, reason: 'scheduled-start', io: { executable: 'mock', runChild: async (_, prompt) => {
    assert.match(prompt, /^予約していた作業の開始条件を満たしました。予約: 「予約作業」。/);
    assert.ok(prompt.includes(`やること: ${options.nextClaude}`)); return { status: 'failure', deferred: true };
  } } });
});
test('定期digestに開始予約と期限超過が出る', async t => {
  const { options, home } = setup(t); const row = addCheck(options);
  // 開始予約は「変化」ではないので、毎朝の定時報告（朝枠）に載ることを確かめる。日付を変えて同枠の重複抑止を避ける。
  for (const [i, status] of ['scheduled', 'start_overdue'].entries()) {
    writeLedger(ledgerFile(home), [{ ...row, status }]);
    assert.match(formatDigest([{ ...row, status }]), /開始予約.*予約作業.*開始条件の最終確認/);
    const messages = [];
    await digest({ home, now: now + i * 86400000, slot: '朝', io: { localOwner: 'owner', notifyOwner: async (_, message) => { messages.push(message); return { delivered: 'dm' }; } } });
    // 2026-11-04 仕様変更: 予約も依頼された進行中の作業として朝夕1通に集約する。
    assert.ok(messages.some(message => /進行中 1件[\s\S]*予約作業/.test(message)));
    assert.equal(messages.length, 1);
  }
});

process.env.ORGIAST_AUTO_RESUME = '1';
test('恒久無効ではない場合は静穏時間でも条件達成の ask を保存し、保存失敗時は通知だけを再試行する', async t => {
  const before = process.env.ORGIAST_AUTO_RESUME;
  delete process.env.ORGIAST_AUTO_RESUME;
  t.after(() => { process.env.ORGIAST_AUTO_RESUME = before; });
  const { options, home } = setup(t, { session: '9873da23-night' }); addCheck(options);
  const night = Date.parse('2026-11-02T16:00:00Z');
  const checkText = '夜間に届いた回答' + 'あ'.repeat(700);
  let checks = 0, attempts = 0, resumes = 0;
  const io = { ...ioBase, clock: () => night, autoResumeDisabledByConfig: () => false,
    executeCheck: () => { checks++; return { code: 0, text: checkText }; },
    resume: async () => { resumes++; },
    addKimInboxItem: (home, options) => {
      if (++attempts === 1) throw Error('disk unavailable');
      return ioBase.addKimInboxItem(home, options);
    } };
  const failed = await run({ home, now: night, io });
  assert.ok(failed.errors.some(error => /disk unavailable/.test(error)));
  const pending = readLedger(ledgerFile(home))[0];
  assert.equal(pending.checkResult, 'ready');
  assert.equal(pending.resumeOutcome, 'disabled');
  assert.equal(pending.autoResumeDisabledNotifiedAt, undefined);
  for (let i = 1; i <= 2; i++) {
    const result = await run({ home, now: night + i * 1000, io });
    assert.equal(result.resumed, 0);
    assert.deepEqual(result.errors, []);
  }
  const asks = listItems(home).filter(item => item.source === 'auto-progress-ready-deferred');
  assert.equal(asks.length, 1);
  const [ask] = asks;
  assert.equal(ask.kind, 'ask');
  assert.equal(ask.priority, 'high');
  assert.match(ask.text, /セッション 9873da23/);
  assert.match(ask.text, /いまの状態: 条件は達成/);
  assert.match(ask.text, /自動再開は行いません/);
  assert.doesNotMatch(ask.text, /未達/);
  assert.ok(ask.text.split('\n').includes(`確認結果: ${checkText.slice(0, 600)}`));
  assert.equal(checks, 1);
  assert.equal(attempts, 2);
  assert.equal(resumes, 0);
});
