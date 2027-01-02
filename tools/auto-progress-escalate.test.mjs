import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isReferenceOnly, escalateKimDecisions, escalationRowKey, escalationText, isNoKimAction, sweepDuplicateEscalations, sweepStaleEscalations } from './auto-progress-escalate.mjs';
import { ledgerFile, writeLedger } from './auto-progress-ledger.mjs';
import { addItem, readInboxItem, updateInboxItem } from './kim-inbox.mjs';
import { escalationDedupeKey, parseEscalation, parseLedgerRef, syncEscalationAnswer } from './lib/escalation-answer-sync.mjs';
const H = 3600000;
const now = Date.parse('2026-11-04T10:00:00Z');
const row = (hours, extra = {}) => ({ ts: new Date(now - hours * H).toISOString(), sessionId: `session-${hours}`, status: 'waiting_user', nextKim: '倉庫の再公開にkim の承認が必要です', promise: '返信を確認して報告', pc: 'test-PC', ...extra });
function setup(t, rows) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'escalate-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return { home, now, io: { readLedger: () => rows, notifyKim: async () => ({ delivered: 'dm' }) } };
}
test('48h boundary, older timestamp, statuses and owner filtering', async t => {
  const opts = setup(t, [row(47.99), row(48), row(49, { status: 'done' }), row(50, { nextKim: '設定を保存' }), row(1, { lastCheckedAt: new Date(now - 50 * H).toISOString() }), row(60, { lastCheckedAt: new Date(now).toISOString() }), row(1, { ts: 'invalid' })]);
  const result = await escalateKimDecisions({ ...opts, dryRun: true });
  assert.equal(result.targets.length, 3);
  assert.equal(result.sent, 0);
  assert.equal(fs.existsSync(path.join(opts.home, '.claude')), false);
});
test('successful delivery persists dedup and allows retry at 24h', async t => {
  const r = row(60), opts = setup(t, [r]);
  let calls = 0;
  opts.io.notifyKim = async (text, options) => { calls++; assert.equal(options.kind, 'ask'); assert.equal(options.kimActionRequired, true); assert.equal(options.sessionId, r.sessionId); return { delivered: 'dm' }; };
  assert.equal((await escalateKimDecisions(opts)).sent, 1);
  const state = JSON.parse(fs.readFileSync(path.join(opts.home, '.claude/auto-progress-escalated.json')));
  assert.equal(state[escalationRowKey(r)], new Date(now).toISOString());
  assert.equal((await escalateKimDecisions({ ...opts, now: now + 24 * H - 1 })).targets.length, 0);
  assert.equal((await escalateKimDecisions({ ...opts, now: now + 24 * H })).sent, 1);
  assert.equal(calls, 2);
});
test('blocked and throwing deliveries continue without recording success', async t => {
  const rows = [row(60), row(61), row(62)], opts = setup(t, rows), errors = [];
  let calls = 0;
  opts.io.stderr = text => errors.push(text);
  opts.io.notifyKim = async () => { calls++; if (calls === 1) return { delivered: 'blocked', reason: 'policy' }; if (calls === 2) throw new Error('offline'); return { delivered: 'dm' }; };
  assert.equal((await escalateKimDecisions(opts)).sent, 1);
  assert.equal(calls, 3);
  assert.match(errors[0], /blocked/);
  assert.match(errors[1], /offline/);
  const state = JSON.parse(fs.readFileSync(path.join(opts.home, '.claude/auto-progress-escalated.json')));
  assert.deepEqual(Object.keys(state), [escalationRowKey(rows[2])]);
});
test('isNoKimAction: 空・なし系は真', () => {
  assert.ok(isNoKimAction(''));
  assert.ok(isNoKimAction('なし'));
  assert.ok(isNoKimAction('無し'));
  assert.ok(isNoKimAction('特になし'));
  assert.ok(isNoKimAction('不要'));
  assert.ok(isNoKimAction('対応不要'));
  assert.ok(isNoKimAction('　なし　'));
});
test('isNoKimAction: 補足付きなしは真（括弧・句読点・ダッシュ・空白）', () => {
  assert.ok(isNoKimAction('なし（kim-PC の電源を入れたままにしておけば自動で進む）'));
  assert.ok(isNoKimAction('不要。自動で進む'));
  assert.ok(isNoKimAction('なし - 自動'));
  assert.ok(isNoKimAction('なし: 自動'));
  assert.ok(isNoKimAction('なし、自動'));
  assert.ok(isNoKimAction('なし（補足）'));
  assert.ok(isNoKimAction('無し（補足）'));
  assert.ok(isNoKimAction('なし【補足】'));
  assert.ok(isNoKimAction('なし[補足]'));
  assert.ok(isNoKimAction('特になし（自動）'));
  assert.ok(isNoKimAction('不要（自動）'));
  assert.ok(isNoKimAction('対応不要（自動）'));
  assert.ok(isNoKimAction('なし。'));
  assert.ok(isNoKimAction('なし,自動'));
  assert.ok(isNoKimAction('不要：自動'));
  assert.ok(isNoKimAction('無し—'));
  assert.ok(isNoKimAction('なしー'));
});
test('isNoKimAction: なしで始まっても文意が続くのは偽', () => {
  assert.ok(!isNoKimAction('なしで進めてよいか判断してください'));
  assert.ok(!isNoKimAction('無しにするか決めてください'));
  assert.ok(!isNoKimAction('不要な下書きを削除してよいか'));
  assert.ok(!isNoKimAction('対応不要とするか決めて'));
});
test('escalateKimDecisions: 補足付き「なし（…）」行はエスカレーション対象外', async t => {
  const opts = setup(t, [
    { ...row(60), nextKim: 'なし（kim-PC の電源を入れたままにしておけば自動で進む）' },
    { ...row(61), nextKim: '倉庫の再公開にkim の承認が必要' },
  ]);
  const result = await escalateKimDecisions({ ...opts, dryRun: true });
  assert.equal(result.targets.length, 1);
  assert.ok(result.targets[0].text.includes('kim の承認が必要'));
});
test('dry-run never sends or modifies existing state', async t => {
  const opts = setup(t, [row(60)]);
  opts.io.notifyKim = () => assert.fail('dry-run must not send');
  fs.mkdirSync(path.join(opts.home, '.claude'));
  const file = path.join(opts.home, '.claude/auto-progress-escalated.json');
  fs.writeFileSync(file, '{}\n');
  assert.equal((await escalateKimDecisions({ ...opts, dryRun: true })).targets.length, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}\n');
  assert.equal(fs.existsSync(file + '.lock'), false);
});
test('nextKim が空または なし の行は owner が kim でも escalate 対象外', async t => {
  const opts = setup(t, [
    { ...row(60), owner: 'kim-PC', nextKim: '' },
    { ...row(61), owner: 'kim-PC', nextKim: 'なし' },
    { ...row(62), owner: 'kim-PC', nextKim: '　なし　' },
    { ...row(63), owner: 'kim-PC', nextKim: '倉庫の再公開にkim の承認が必要' },
  ]);
  const result = await escalateKimDecisions({ ...opts, dryRun: true });
  assert.equal(result.targets.length, 1);
  assert.ok(result.targets[0].text.includes('kim の承認が必要'));
});
test('nextKim が「なし（説明）」形式の行も escalate 対象外（先頭一致＋区切り文字）', async t => {
  const opts = setup(t, [
    { ...row(60), owner: 'kim-PC', nextKim: 'なし（kim-PC の電源を入れたままにしておけば自動で進む）' },
    { ...row(61), owner: 'kim-PC', nextKim: 'なし (自動)' },
    { ...row(62), owner: 'kim-PC', nextKim: '不要。自動で進む' },
    { ...row(63), owner: 'kim-PC', nextKim: 'なしで良いか確認してください' },
    { ...row(64), owner: 'kim-PC', nextKim: '不要品の処分を判断' },
    { ...row(65), owner: 'kim-PC', nextKim: 'なし' },
    { ...row(66), owner: 'kim-PC', nextKim: 'kim の承認が必要です' },
    { ...row(67), owner: 'kim-PC', nextKim: 'なし. 自動で進む' },
  ]);
  const result = await escalateKimDecisions({ ...opts, dryRun: true });
  assert.equal(result.targets.length, 3);
  for (const decision of ['なしで良いか確認してください', '不要品の処分を判断', 'kim の承認が必要です']) {
    assert.ok(result.targets.some(target => target.text.includes(decision)), decision);
  }
});
test('message preserves decision text and caps context lengths', () => {
  const text = escalationText(row(60, { nextKim: 'あ'.repeat(2001), promise: '約'.repeat(201) }), now);
  assert.match(text, /判断待ち 2日/);
  assert.ok(text.includes('あ'.repeat(2000)));
  assert.ok(!text.includes('あ'.repeat(2001)));
  assert.ok(text.includes('約'.repeat(200)));
  assert.ok(!text.includes('約'.repeat(201)));
  assert.match(text, /PC test-PC \/ セッション session- \/ 台帳 ts/);
});

test('同じ行の ask が受信箱にあれば新しく積まず、回答済みなら台帳へ書き戻す（2026-11-19 重複質問）', async t => {
  const open = row(60), answered = row(70, { sessionId: 'abcdef12-0000' }), fresh = row(80);
  const opts = setup(t, [open, answered, fresh]);
  const ask = (r, extra) => ({ id: 'ki-x', kind: 'ask', text: escalationText(r, now - 24 * H), ...extra });
  const synced = [], sentOptions = [];
  opts.io.listInbox = () => [ask(open, { status: 'open' }), ask(answered, { status: 'answered', answer: '既製品ですすめて', answeredAt: new Date(now - H).toISOString() })];
  opts.io.syncAnswer = (home, item) => { synced.push(item.answer); return true; };
  opts.io.notifyKim = async (text, options) => { sentOptions.push(options); return { delivered: 'session-inbox' }; };
  const result = await escalateKimDecisions(opts);
  assert.equal(result.sent, 1);
  assert.deepEqual(result.targets.map(target => target.rowKey), [escalationRowKey(fresh)]);
  assert.deepEqual(result.suppressed.map(entry => entry.reason).sort(), ['already-open', 'answered']);
  assert.deepEqual(synced, ['既製品ですすめて']);
  assert.equal(sentOptions[0].dedupeKey, `auto-progress-escalate:${escalationRowKey(fresh)}`);
  assert.equal(sentOptions[0].source, 'auto-progress-escalate');
});

test('parseLedgerRef: 言い換えられた本文の台帳参照を抽出し、参照なしは null', () => {
  assert.deepEqual(parseLedgerRef('（元の約束: A ならサーバー側と画面の実装をほかのAIに任せ… / PC DESKTOP-N429M3V / セッション 3d10ac07 / 台帳 ts 2026-11-02T10:15:00.887Z）'),
    { session: '3d10ac07', ts: '2026-11-02T10:15:00.887Z' });
  assert.deepEqual(parseLedgerRef('（元の約束: … / セッション　a152106d / 任意の文字 / 台帳　ts 2026-10-15T09:43:23.454Z）'),
    { session: 'a152106d', ts: '2026-10-15T09:43:23.454Z' });
  assert.equal(parseLedgerRef('台帳フッターの無い判断依頼です'), null);
});

test('escalateKimDecisions: 旧形式の open ask も緩い台帳参照で抑止する', async t => {
  const target = row(60, { sessionId: 'a152106d-more' });
  const opts = setup(t, [target]);
  opts.io.listInbox = () => [{ id: 'legacy-open', kind: 'ask', status: 'open', text: `言い換え本文\n（セッション a152106d / 台帳 ts ${target.ts}）` }];
  const result = await escalateKimDecisions({ ...opts, dryRun: true });
  assert.deepEqual(result.targets, []);
  assert.deepEqual(result.suppressed, [{ rowKey: escalationRowKey(target), reason: 'already-open-loose', items: ['legacy-open'] }]);
});

test('sweepDuplicateEscalations: 同じ台帳参照の最新1件を残し、異なる参照とフッターなしは対象外', async t => {
  const { home } = setup(t, []);
  const make = async (idSuffix, session, ts, createdAt, withFooter = true) => {
    const item = await addItem(home, { kind: 'ask', text: withFooter ? `本文 ${idSuffix}\n（セッション ${session} / 台帳 ts ${ts}）` : `本文 ${idSuffix}` }, { drain: false, localOnly: true });
    updateInboxItem(home, item.id, current => { current.createdAt = createdAt; });
    return item.id;
  };
  const ts = '2026-11-02T10:15:00.887Z';
  const oldest = await make('oldest', '3d10ac07', ts, '2026-11-01T00:00:00Z');
  const newest = await make('newest', '3d10ac07', ts, '2026-11-03T00:00:00Z');
  const middle = await make('middle', '3d10ac07', ts, '2026-11-02T00:00:00Z');
  const other = await make('other', 'different', ts, '2026-11-04T00:00:00Z');
  const noFooter = await make('no-footer', '', '', '2026-11-05T00:00:00Z', false);
  const result = sweepDuplicateEscalations({ home, now, io: { dropItem: () => assert.fail('dry-run must not call dropItem') } });
  assert.equal(result.dropped, 2);
  assert.equal(result.kept, 1);
  assert.equal(result.groups[0].keptId, newest);
  assert.deepEqual(new Set(result.groups[0].droppedIds), new Set([oldest, middle]));
  for (const id of [oldest, newest, middle, other, noFooter]) assert.equal(readInboxItem(home, id).status, 'open');

  let dropCalls = 0;
  const applied = sweepDuplicateEscalations({ home, now, dryRun: false, io: { dropItem: (...args) => { dropCalls++; return updateInboxItem(args[0], args[1], item => Object.assign(item, { status: 'dropped' })); } } });
  assert.equal(dropCalls, 2);
  assert.equal(applied.dropped, 2);
  assert.equal(readInboxItem(home, newest).status, 'open');
  assert.equal(readInboxItem(home, other).status, 'open');
  assert.equal(readInboxItem(home, noFooter).status, 'open');
});

test('message includes ask and nextClaude with capped lengths', () => {
  const text = escalationText(row(60, { ask: '問'.repeat(1501), nextClaude: '次'.repeat(151) }), now);
  assert.equal(text.split('\n')[1], '問'.repeat(1500));
  assert.doesNotMatch(text, /（ask:/);
  assert.ok(text.includes(`（次の手: ${'次'.repeat(150)}）`));
  assert.doesNotMatch(escalationText(row(60), now), /（ask:|（次の手:/);
});

async function setupSweep(t, status, { age = 120 * H, legacy = false } = {}) {
  const r = row(144, { status });
  const { home } = setup(t, []);
  writeLedger(ledgerFile(home), status ? [r] : []);
  const key = escalationRowKey(r);
  const file = path.join(home, '.claude', 'auto-progress-escalated.json');
  const state = { [key]: r.ts, unrelated: r.ts };
  fs.writeFileSync(file, JSON.stringify(state));
  const inboxOptions = { kind: 'ask', source: 'auto-progress-escalate', text: escalationText(r, now),
    ...(legacy ? {} : { sessionId: r.sessionId, dedupeKey: escalationDedupeKey(key) }) };
  const item = await addItem(home, inboxOptions, { drain: false, localOnly: true });
  updateInboxItem(home, item.id, current => { current.createdAt = new Date(now - age).toISOString(); });
  return { home, r, item, file, state, inboxOptions, opts: { home, now } };
}

test('sweepStaleEscalations: 5日未満の ask は取り下げない', async t => {
  const { opts, home, item } = await setupSweep(t, 'done', { age: 120 * H - 1 });
  assert.deepEqual(sweepStaleEscalations(opts).dropped, []);
  assert.equal(readInboxItem(home, item.id).status, 'open');
});

test('sweepStaleEscalations: 5日以上経過した終了行の ask を取り下げ、再送できる', async t => {
  for (const status of ['done', 'expired', 'superseded', 'skipped']) {
    const { opts, home, r, item, file, state, inboxOptions } = await setupSweep(t, status);
    const { dropped } = sweepStaleEscalations(opts);
    assert.deepEqual(dropped.map(entry => [entry.id, entry.rowStatus]), [[item.id, status]]);
    assert.equal(readInboxItem(home, item.id).status, 'dropped');
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), { unrelated: state.unrelated });
    assert.deepEqual(sweepStaleEscalations(opts).dropped, []);
    writeLedger(ledgerFile(home), [{ ...r, status: 'waiting_user' }]);
    const result = await escalateKimDecisions({ ...opts, io: { notifyKim: async () => {
      const resent = await addItem(home, inboxOptions, { drain: false, localOnly: true });
      assert.notEqual(resent.id, item.id);
      assert.equal(resent.status, 'open');
      return { delivered: 'session-inbox' };
    } } });
    assert.equal(result.sent, 1);
  }
});

test('sweepStaleEscalations: 元の行が見つからない旧形式 ask を取り下げる', async t => {
  const { opts, home, item, file, state } = await setupSweep(t, undefined, { legacy: true });
  assert.equal(sweepStaleEscalations(opts).dropped[0].rowStatus, 'missing');
  assert.equal(readInboxItem(home, item.id).status, 'dropped');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { unrelated: state.unrelated });
});

test('sweepStaleEscalations: dry-run は状態を変更しない', async t => {
  const { opts, home, item, file, state } = await setupSweep(t, 'done');
  assert.equal(sweepStaleEscalations({ ...opts, dryRun: true }).dropped[0].id, item.id);
  assert.equal(readInboxItem(home, item.id).status, 'open');
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(state));
  assert.equal(fs.existsSync(file + '.lock'), false);
});

test('sweepStaleEscalations: 継続中の行はスキップする', async t => {
  for (const status of ['open', 'waiting_user', 'stalled', 'overdue']) {
    const { opts, home, item } = await setupSweep(t, status);
    assert.deepEqual(sweepStaleEscalations(opts).dropped, []);
    assert.equal(readInboxItem(home, item.id).status, 'open');
  }
});

const pointer = '上の承認に「はい」か「いいえ」で答える。';
const decision = 'アプリを自動で公開し直している仕組み（ウォッチドッグ）を止め、所有者の kim@orgiast.jp で公開し直してよいか。';
const body = [
  '起きたこと: バーコードアプリが 12/18 から倉庫で開けません。…',
  '判断してほしいこと: ' + decision,
  '「はい」の場合の金さんの操作: …',
  '返事の例: 「はい」／「いいえ、別の直し方で」',
].join('\n');
const report = ['【kim 確認用の全文】', body, '', '次に kim がすること: ' + pointer].join('\n');
const waiting = extra => row(60, { sessionId: '35ac50b5-test', pc: os.hostname(), owner: 'kim-PC', nextKim: pointer, ...extra });
const statePath = home => path.join(home, '.claude/auto-progress-escalated.json');

test('参照だけの指示と具体的な依頼を区別する', () => {
  for (const text of [pointer, '上記の確認事項に答える', '先ほどの質問に回答', '前の承認待ち']) {
    assert.equal(isReferenceOnly(text), true, text);
  }
  for (const text of ['上記の確認事項に倉庫の担当者名を記入', '前の承認を取り消す', '再公開を承認する', '上の承認に答える。対象は倉庫アプリ']) {
    assert.equal(isReferenceOnly(text), false, text);
  }
});

test('質問1021の再現: 最後の報告から全文を補い、台帳参照と回答の書き戻しを保つ', async t => {
  const target = waiting(), opts = setup(t, [target]);
  const dir = path.join(opts.home, '.claude/projects/project');
  fs.mkdirSync(dir, { recursive: true });
  const assistant = text => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  fs.writeFileSync(path.join(dir, target.sessionId + '.jsonl'), [assistant('古い報告'), assistant(report), '{}'].join('\n'));
  const result = await escalateKimDecisions(opts);
  assert.equal(result.sent, 1);
  const { text } = result.targets[0];
  assert.ok(text.startsWith('【要対応・kim の判断待ち 2日】' + pointer + '\n' + body + '\n（元の約束: '));
  const item = { id: 'test', text, status: 'answered', answer: 'はい' };
  const ref = { session: '35ac50b5', ts: target.ts };
  assert.deepEqual(parseEscalation(item), ref);
  assert.deepEqual(parseLedgerRef(text), ref);
  writeLedger(ledgerFile(opts.home), [target]);
  assert.equal(syncEscalationAnswer(opts.home, item, { now }), true);
  const saved = JSON.parse(fs.readFileSync(ledgerFile(opts.home), 'utf8'));
  assert.equal(saved.kimAnswer, 'はい');
  assert.equal(saved.nextKim, 'なし');
});

for (const reason of ['別PC', 'ファイルなし', '全文なし']) {
  test(reason + 'なら参照だけの問いを保留してstateを残さない', async t => {
    const target = waiting(), opts = setup(t, [target]);
    if (reason === '別PC') {
      target.pc += '-other';
      opts.io.readSessionText = () => assert.fail('別PCの記録は読まない');
    }
    if (reason === '全文なし') opts.io.readSessionText = () => '報告のみ';
    const result = await escalateKimDecisions(opts);
    assert.equal(result.suppressed[0].reason, 'no-substance');
    assert.deepEqual(result.targets, []);
    assert.equal(fs.existsSync(statePath(opts.home)), false);
    target.ask = body;
    assert.equal((await escalateKimDecisions(opts)).sent, 1);
  });
}

test('具体的な指示は単独でも送る。補完できれば1500文字まで追加する', async t => {
  const target = waiting({ nextKim: '倉庫アプリの再公開を承認する' }), opts = setup(t, [target]);
  opts.io.readSessionText = () => '';
  assert.equal((await escalateKimDecisions({ ...opts, dryRun: true })).targets[0].text, escalationText(target, now));
  opts.io.readSessionText = () => '【kim 確認用の全文】\n' + '文'.repeat(1600);
  assert.equal((await escalateKimDecisions(opts)).targets[0].text.split('\n')[1], '文'.repeat(1500));
});

for (const status of ['open', 'dropped', 'answered']) {
  test('別の項目の判断文が一致する場合 ' + status, async t => {
    const target = waiting({ ask: body }), opts = setup(t, [target]);
    opts.io.readSessionText = () => assert.fail('askを優先');
    opts.io.listInbox = () => [{ id: 'other', kind: 'ask', source: 'other', status, text: '別の説明 ' + decision.replaceAll(' ', '\n　 ') }];
    const result = await escalateKimDecisions(opts);
    assert.deepEqual(result.targets, []);
    assert.equal(result.suppressed[0].reason, status === 'open' ? 'same-question-open' : 'same-question-closed');
    if (status === 'open') assert.equal(fs.existsSync(statePath(opts.home)), false);
    else {
      assert.equal(JSON.parse(fs.readFileSync(statePath(opts.home)))[escalationRowKey(target)], new Date(now).toISOString());
      assert.deepEqual((await escalateKimDecisions(opts)).suppressed, []);
    }
  });
}

test('短い判断文は先頭一致に切り替えず、判断文なしでは30〜60文字で照合する', async t => {
  const target = waiting(), opts = setup(t, [target]);
  for (const [ask, suppress] of [['長'.repeat(70) + '\n判断してほしいこと：' + '短'.repeat(19), false],
    ['文'.repeat(29), false], ['文'.repeat(30), true], ['文'.repeat(60) + '末尾', true]]) {
    target.ask = ask;
    opts.io.listInbox = () => [{ kind: 'ask', status: 'open', text: ask.replace('末尾', '違い') }];
    assert.equal((await escalateKimDecisions({ ...opts, dryRun: true })).suppressed.length, Number(suppress));
  }
});

const reminders = [
  '次の3件に、はい・いいえで答えてください。推奨はどれも「はい」です。送信文の全文は受信箱（kim-inbox）のカードにあります。',
  '受信箱のカード3枚に「はい／いいえ」で答えてください。推奨はどれも「はい」です。',
  'kim-inbox の3件に「はい／いいえ」で返事をお願いします。どれも推奨は「はい」で、文面は各カードに全文あります。',
  '1〜3に「はい／いいえ」で返事をお願いします（3件とも未回答です）。詳細と送信文の全文は kim-inbox にあります。',
  '次の2件に返事をください。1件目を優先してください。',
];

test('本文のない催促は長文でも送らず、本文を書き足した行は次回送れる', async t => {
  const padding = 'ご対応をお願いします。'.repeat(8);
  const rows = [...reminders, ...['別紙に回答してください。', 'この３点に答えてください。',
    '（１）～（３）に返事をお願いします。', '各カードを確認してください。'].map(s => s + padding),
    '**次の2件に返事をください。**', 'あ'.repeat(79), 'kim の承認が必要です'].map((nextKim, i) => row(60 + i, { owner: 'kim-PC', nextKim }));
  const opts = setup(t, rows);
  const result = await escalateKimDecisions(opts);
  assert.deepEqual(result.suppressed, rows.map(r => ({ rowKey: escalationRowKey(r), reason: 'no-substance' })));
  assert.deepEqual(result.targets, []);
  assert.equal(fs.existsSync(statePath(opts.home)), false);
  rows[0].ask = '1. 例示さんへ（Discord）\n見積書を明日送ってもよいですか？';
  assert.equal((await escalateKimDecisions(opts)).sent, 1);
});

test('80字の境界、短い可否の問い、同じ文中に項目がある依頼は通す', async t => {
  const rows = ['あ'.repeat(80), '見積書を送ってもよいですか？', '入館カードを更新しますか？',
    'この2件の見積書をまとめて送ってよいですか？',
    reminders[4] + '\n1. 例示さんへ（Discord）\n見積書を送ります。\n2. 案内状を郵送します。']
    .map((nextKim, i) => row(60 + i, { owner: 'kim-PC', nextKim }));
  const result = await escalateKimDecisions(setup(t, rows));
  assert.deepEqual(result.targets.map(target => target.rowKey), rows.map(escalationRowKey));
});

test('継続中の古い催促は dry-run でだけ数え、本文付きは除外する', async t => {
  const r = row(144, { nextKim: reminders[0] });
  const items = ['', '1. 例示さんへ（Discord）\n見積書を送ります。'].map((body, i) => ({
    id: String(i), kind: 'ask', source: 'auto-progress-escalate', status: 'open',
    createdAt: r.ts, text: escalationText(r, now, body),
  }));
  const opts = setup(t, [r]);
  opts.io.listInboxMatches = (_, filter) => items.filter(filter);
  opts.io.dropItem = () => assert.fail('継続中の行は取り下げない');
  assert.deepEqual(sweepStaleEscalations({ ...opts, dryRun: true }), { dropped: [], pointerIds: ['0'] });
  assert.deepEqual(sweepStaleEscalations(opts), { dropped: [] });
});
