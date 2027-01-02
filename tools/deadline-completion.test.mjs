import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkCompletion, companyOf, queryTerms, validateCompletion } from './lib/deadline-completion.mjs';
import { runWatch, manualOperation, formatDigest, sourceMetadata } from './deadline-watch.mjs';
import { runDetect } from './deadline-detect.mjs';
import { plan } from './deadline-ledger-migrate.mjs';
import { ARCHIVE_TAB, DEFAULT_CONFIG, HEADERS, serializeRow, createLedger, dataPath, readJson } from './deadline-ledger.mjs';
import { mobilePushQueueFile } from './lib/mobile-push-queue.mjs';

const config = { ...DEFAULT_CONFIG, sheetId: 'test', vehicleSheetId: '', mailboxes: ['a@example.invalid', 'b@example.invalid'] };
const today = '2026-12-24';
const base = { id: 'D-639', title: '医療法人阡周会への施工実施', kind: 'その他', due: '2026-11-29', status: '未完了',
  sourceId: 'mail:639', notes: '{"threadId":"abc"}\n以前の備考', rowNumber: 2, header: HEADERS };
const done = { status: 'done', reason: '設営完了のお礼', evidenceIds: ['sent-id'] };
const unknown = { status: 'unknown', reason: '不明', evidenceIds: [] };
function homeFor(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'completion-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}
async function watch(t, rows, options = {}) {
  const home = homeFor(t), writes = [], ops = [], state = options.state || {};
  const result = await runWatch({ home, config, today, rows, state,
    request: async () => assert.fail('外部通信禁止'), readInbox: async () => [],
    ledger: { batchPatch: async entries => writes.push(...entries) },
    inboxBatch: async batch => { ops.push(...batch); return batch.map(op => ({ ...op, ok: true })); },
    completionCheck: async () => unknown, ...options });
  assert.deepEqual(result.errors, []);
  return { home, ops, writes, state, ...result };
}
function mailRequest(url, { user, scope, method }) {
  assert.equal(method, undefined);
  assert.match(scope, /gmail.readonly$/);
  const u = new URL(url);
  if (u.pathname.endsWith('/messages')) {
    const q = '"医療法人阡周会" after:2026/11/26';
    assert.ok([q, 'in:sent ' + q].includes(u.searchParams.get('q')));
    return { messages: user === config.mailboxes[1] ? [{ id: 'sent-id' }] : [] };
  }
  assert.match(u.pathname, /sent-id$/);
  return { id: 'sent-id', internalDate: String(Date.parse('2026-12-04')), snippet: '設営完了のお礼', payload: { headers: [
    { name: 'Subject', value: '施工の件' }, { name: 'From', value: user }, { name: 'Date', value: '2026-12-04' }] } };
}

test('施工完了メールのIDを検証し、備考末尾に追記して通知しない', async t => {
  const row = { ...base };
  const { home, ops, writes, warnings } = await watch(t, [row], {
    request: mailRequest, completionCheck: (r, opts) => checkCompletion(r, { ...opts, ask: async (provider, prompt) => {
      assert.equal(provider, 'gemini');
      for (const text of ['施工の件', '2026-12-04', config.mailboxes[1], '設営完了のお礼', 'sent-id']) assert.ok(prompt.includes(text));
      return { ...done, evidenceIds: ['fake', 'sent-id'] };
    } }) });
  assert.deepEqual(warnings, []);
  assert.equal(writes[0].changes.status, '完了');
  assert.equal(writes[0].changes.completedAt, today);
  assert.equal(row.notes, base.notes + '\n自動照合で完了: 設営完了のお礼 (根拠 sent-id)');
  assert.deepEqual(sourceMetadata(row), { threadId: 'abc' });
  assert.deepEqual(ops, []);
  assert.equal(fs.existsSync(mobilePushQueueFile(home)), false);
  assert.deepEqual(readJson(dataPath(home, 'state.json')).completionChecks[base.sourceId], { at: today, ...done });
});

test('証拠なしのその他は開いたまま、通知だけ閉じて集計する', async t => {
  const row = { ...base };
  const { ops, home, writes, warnings } = await watch(t, [row], {
    completionCheck: checkCompletion, request: async () => ({ messages: [] }), readInbox: async () => [row.id] });
  assert.deepEqual(warnings, []);
  assert.deepEqual(ops, [{ type: 'close', key: row.id }]);
  assert.deepEqual(Object.keys(writes[0].changes), ['remainingDays']);
  assert.equal(fs.existsSync(mobilePushQueueFile(home)), false);
  const digest = readJson(dataPath(home, 'digest.json')).text;
  assert.match(digest, /期限超過でAI照合待ち 1件（台帳で確認）/);
  assert.doesNotMatch(digest, /D-639/);
});

test('支払はunknownでも通知し、未照合の車検も残す', async t => {
  const { ops, home } = await watch(t, [{ ...base, kind: '支払' }, { ...base, sourceId: 'V01', id: 'V01', readOnly: true, kind: '車検' }]);
  assert.match(ops[0].text, /完了の記録は自動照合で見つかっていません/);
  assert.match(ops[1].text, /未照合/);
  assert.match(fs.readFileSync(mobilePushQueueFile(home), 'utf8'), /D-639/);
});

test('期限前と当日は照合せず従来の通知を送る', async t => {
  for (const due of ['2026-12-25', today]) {
    const { ops, state } = await watch(t, [{ ...base, due }]);
    assert.equal(state.completionChecks, undefined);
    assert.match(ops[0].text, /あと[01]日/);
    assert.doesNotMatch(ops[0].text, /照合/);
  }
});

test('アーカイブにD-005がある場合は検出・移行ともD-006を採番', async t => {
  const archive = [{ id: 'D-005', title: '完了済み' }];
  const document = { source: 'Gmail', sourceRef: 'test', date: today, text: '12月25日までに回答' };
  const result = await runDetect({ home: homeFor(t), config, state: {}, dryRun: true, now: new Date(today),
    ledger: { read: async tab => tab === ARCHIVE_TAB ? archive : [] },
    sources: [{ key: 'test', load: async () => ({ documents: [document], next: {} }) }],
    ask: async () => ({ items: [{ ...base, sourceRef: 'test', confidence: 0.95, due: '2026-12-25', quote: document.text, action: '返信' }] }) });
  assert.equal(result.items[0]?.id, 'D-006');
  assert.equal(plan({ target: { main: [], candidates: [], archive }, sources: [{ id: 'old', main: [base] }] }).incoming[0].id, 'D-006');
});

test('空の根拠または架空のメールIDでは完了にしない', async t => {
  for (const evidenceIds of [[], ['fake']]) {
    const { decisions, state } = await watch(t, [{ ...base }], { request: mailRequest,
      completionCheck: (row, opts) => checkCompletion(row, { ...opts, ask: async () => ({ ...done, evidenceIds }) }) });
    assert.equal(decisions[0].status, '未完了');
    assert.equal(state.completionChecks[base.sourceId].status, 'unknown');
  }
});

test('照合失敗は警告とし、7日間は再照合せず、上限内で未照合を優先', async t => {
  const { state, warnings } = await watch(t, [{ ...base }], { completionCheck: async () => { throw Error('検索失敗'); } });
  assert.equal(warnings[0].warning, '検索失敗');
  const calls = [];
  const completionCheck = async row => { calls.push(row.id); return { status: 'open', reason: '作業未実施', quote: 'まだ作業を実施できていません' }; };
  await watch(t, [{ ...base }], { state, completionCheck, today: '2026-12-30' });
  assert.deepEqual(calls, []);
  const rows = [{ ...base }, { ...base, id: 'D-640', sourceId: '', rowNumber: 3 }];
  const { ops } = await watch(t, rows, { state, completionCheck, today: '2026-12-31', config: { ...config, completionCheckLimit: 1 } });
  assert.deepEqual(calls, ['D-640']);
  assert.match(ops[0].text, /作業未実施/);
  assert.match(formatDigest(rows, '2026-12-31', config, state), /D-640.*作業未実施/);
  await watch(t, rows, { state, completionCheck, today: '2026-12-31' });
  assert.deepEqual(calls, ['D-640', 'D-639']);
});

test('重複IDは手動更新を拒否し、一括更新では該当行だけを完了して他方の通知を守る', async t => {
  const values = [HEADERS, serializeRow(base), serializeRow({ ...base, title: '別の支払', sourceId: 'other', kind: '支払' })];
  const cells = [];
  const ledger = createLedger({ config, sheets: { get: async () => values, batchUpdate: async (_, data) => cells.push(...data) } });
  for (const operation of ['done', 'drop', 'defer']) {
    await assert.rejects(manualOperation({ operation, ledger, id: base.id, dryRun: true }), /重複.*施工実施.*別の支払/);
  }
  await assert.rejects(ledger.patch(base.id, { status: '完了' }), /重複/);
  await assert.rejects(ledger.batchPatch([{ id: base.id, changes: { status: '完了' } }]), /重複/);
  const { ops } = await watch(t, await ledger.read(), { ledger, readInbox: async () => [base.id],
    completionCheck: async row => row.sourceId === 'other' ? unknown : done });
  assert.deepEqual(ops.map(op => op.type), ['add']);
  assert.match(ops[0].text, /別の支払/);
  assert.deepEqual(cells.filter(c => /![GN]/.test(c.range)).map(c => c.range), ["'期限台帳'!G2", "'期限台帳'!N3"]);
});

test('会社名の抽出と相手先不明時の検索スキップ', async () => {
  assert.equal(companyOf({ title: '株式会社北星様への納品' }), '株式会社北星');
  assert.equal(companyOf({ title: '【案内】山田様へ連絡' }), '山田');
  assert.equal((await checkCompletion({ title: '回答' }, { request: () => assert.fail() })).status, 'unknown');
});

const open = { status: 'open', reason: '作業未実施', evidenceIds: ['m1'] };
const quote = 'まだ作業を実施できていません';

test('未完了の引用は期限翌日0時（JST）以降のメール原文に限る', () => {
  const due = '2026-11-27';
  const mail = { id: 'm1', subject: '進捗', snippet: quote, at: Date.parse('2026-11-28T00:00:00+09:00') };
  assert.equal(validateCompletion(open, [mail], due).status, 'unknown');
  assert.equal(validateCompletion({ ...open, quote: 'まだ未着です' }, [mail], due).status, 'unknown');
  assert.equal(validateCompletion({ ...open, quote }, [{ ...mail, at: mail.at - 1000 }], due).status, 'unknown');
  for (const snippet of [quote, 'お支払いが確認できておりません', 'まだご返信をいただけておりません']) {
    const result = validateCompletion({ ...open, quote: snippet }, [{ ...mail, snippet }], due);
    assert.equal(result.status, 'open');
    assert.equal(result.quote, snippet);
  }
});

test('未完了の引用がある場合だけ通知する', async t => {
  const silent = await watch(t, [{ ...base }], { completionCheck: async () => open });
  assert.deepEqual(silent.ops, []);
  assert.equal(fs.existsSync(mobilePushQueueFile(silent.home)), false);
  const notified = await watch(t, [{ ...base }], { completionCheck: async () => ({ ...open, quote }) });
  assert.match(fs.readFileSync(mobilePushQueueFile(notified.home), 'utf8'), /D-639/);
});

test('引用のない当日のopenは再照合し、不明なら通知しない', async t => {
  const state = { completionChecks: { [base.sourceId]: { ...open, at: today } } };
  const calls = [];
  const { ops, home } = await watch(t, [{ ...base }], { state,
    completionCheck: async row => { calls.push(row.id); return unknown; } });
  assert.deepEqual(calls, ['D-639']);
  assert.deepEqual(ops, []);
  assert.equal(fs.existsSync(mobilePushQueueFile(home)), false);
});

test('検索語は会社名と担当者名を分け、医療法人名を保持する', () => {
  assert.deepEqual(queryTerms({ title: '日本コンベンションサービス中野様へ 12/9 打合せの確定返信' }), ['日本コンベンションサービス', '中野']);
  assert.deepEqual(queryTerms({ company: '株式会社北星' }), ['北星']);
  assert.deepEqual(queryTerms({ title: base.title }), ['医療法人阡周会']);
});

test('通常検索が30件でも送信済みを先に読み、下書きをプロンプトから除く', async () => {
  const reads = [];
  const regular = Array.from({ length: 30 }, (_, i) => ({ id: i === 0 ? 'draft-id' : 'normal-' + i }));
  const request = async url => {
    const u = new URL(url);
    const q = u.searchParams.get('q');
    if (q) return { messages: q.startsWith('in:sent ') ? [{ id: 'sent-id' }] : regular };
    const id = u.pathname.split('/').at(-1);
    reads.push(id);
    return { id, internalDate: String(Date.parse('2026-12-04')), snippet: id,
      labelIds: id === 'draft-id' ? ['DRAFT'] : [] };
  };
  const result = await checkCompletion(base, { config, request, ask: async (_, prompt) => {
    assert.match(prompt, /sent-id/);
    assert.match(prompt, /normal-1/);
    assert.doesNotMatch(prompt, /draft-id/);
    return done;
  } });
  assert.equal(reads[0], 'sent-id');
  assert.ok(reads.includes('draft-id'));
  assert.equal(result.status, 'done');
});
