import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askCandidate, chatAwId, normalizeExtractedItem, shouldAdvance } from './lib/approval-chat-watch.mjs';
import { createDecisionEngine, replay, main, analysisPrompt, processBatch, selectRunMessages, renderStatus } from './approval-chat-watch.mjs';
import { createLlmJudge } from './lib/ask-classifier.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'approval-chat-watch.json')));
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'approval-chat-watch', 'cases.json'))).messages;

const askVerdict = { isAsk: true, isProgressQuestion: false, items: [{
  title: '備品の購入', decisionPoints: ['上限の承認'], deadlineAt: null, arrivalAt: '2026-12-16T10:00:00+09:00',
  kind: 'purchase', consequence: '納品に間に合わない', ledgerRef: null, isRepush: false,
}] };

function fakeDecisions() {
  return {
    async analyze(message) {
      if (message.id === 'a1') return askVerdict;
      return { isAsk: false, isProgressQuestion: message.id === 'k1', items: [] };
    },
    async resolves(item, message) { return { match: message.id === 'k2' }; },
    async registers() { return { match: false }; },
    async linksProgress() { return { match: true }; },
  };
}

test('候補、ID、未来の必着から期限を逆算する', () => {
  assert.equal(askCandidate(FIX[0].text), true);
  assert.match(chatAwId('c', 'm', 0), /^AW-CHAT-[0-9a-f]{8}$/);
  const item = normalizeExtractedItem(askVerdict.items[0], FIX[0], CONFIG);
  assert.equal(item.deadlineAt, '2026-12-15T03:00:00.000Z');
  assert.equal(normalizeExtractedItem({ ...askVerdict.items[0], deadlineAt: '2020-01-01T00:00:00+09:00' }, FIX[0], CONFIG).deadlineAt, '2026-12-15T03:00:00.000Z');
});

test('本文にない期限を捨て、本文にある必着から購入期限を逆算する', () => {
  const raw = { ...askVerdict.items[0], deadlineText: '12月14日中に承認がなければ停止', deadlineAt: '2026-12-15T23:59:00+09:00' };
  const item = normalizeExtractedItem(raw, FIX[0], CONFIG);
  assert.equal(item.arrivalAt, '2026-12-16T01:00:00.000Z');
  assert.equal(item.deadlineAt, '2026-12-15T03:00:00.000Z');
  const inventedArrival = normalizeExtractedItem({ ...raw, arrivalAt: '2026-12-18T10:00:00+09:00' }, FIX[0], CONFIG);
  assert.equal(inventedArrival.arrivalAt, null);
  assert.equal(inventedArrival.deadlineAt, null);
});

test('購入の本文期限より必着逆算が早ければ崩れる期限と根拠を逆算にする', () => {
  const message = { ...FIX[0], text: '発注〜12月16日午前着' };
  const item = normalizeExtractedItem({ ...askVerdict.items[0], deadlineText: '発注〜12月16日午前着',
    deadlineAt: '2026-12-16T10:00:00+09:00', arrivalAt: '2026-12-16T12:00:00+09:00' }, message, CONFIG);
  assert.equal(item.deadlineAt, '2026-12-15T03:00:00.000Z');
  assert.equal(item.deadlineBasis, '必着 12/16 から逆算（前日12:00）');
});

test('ledgerRef は台帳番号だけを採る', () => {
  assert.equal(normalizeExtractedItem({ ...askVerdict.items[0], ledgerRef: 'ボード版2026-12-14-案1' }, FIX[0], CONFIG).ledgerRef, null);
  assert.equal(normalizeExtractedItem({ ...askVerdict.items[0], ledgerRef: '#98' }, FIX[0], CONFIG).ledgerRef, '#98');
  assert.equal(normalizeExtractedItem({ ...askVerdict.items[0], ledgerRef: '承認待ち #98' }, FIX[0], CONFIG).ledgerRef, '#98');
});

test('報告後の別件依頼と架空期限禁止をプロンプトで明示する', () => {
  const prompt = analysisPrompt({ ...FIX[0], text: '前半は報告。後半の可否はまだです。一言ください。' });
  assert.match(prompt, /前半が報告でも、後半に別件の可否・承認/);
  assert.match(prompt, /変える場合は一言ください.*false/);
  assert.match(prompt, /本文に書かれていない期限・日付・時刻を作らない/);
  assert.equal(askCandidate('完了報告です。別件の可否はまだです。一言ください。'), true);
});

test('分類上限450と approval-chat-watch のジョブ名を子プロセスへ渡す', async () => {
  assert.equal(CONFIG.llmCapPerHour, 450);
  let childEnv;
  const judge = createLlmJudge('deepseek', { llmCapPerHour: CONFIG.llmCapPerHour, job: 'approval-chat-watch', execute: async (_file, _args, options) => {
    childEnv = options.env; return { stdout: '{"ok":true}' };
  } });
  await judge('test');
  assert.equal(childEnv.ORGIAST_JOB, 'approval-chat-watch');
  assert.equal(childEnv.ORGIAST_LLM_CAP_CLASSIFICATION_PER_HOUR, '450');
});

test('1回40呼び出しで止め、保留より先へカーソルを進めず、初回は30分だけ見る', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-run-cap-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0;
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile: path.join(dir, 'cache.json'), maxCalls: CONFIG.maxLlmCallsPerRun,
    llm: async () => { calls++; return '{"isAsk":false,"isProgressQuestion":false,"items":[]}'; },
    llm2: async () => { throw new Error('unexpected fallback'); } });
  const messages = Array.from({ length: 45 }, (_, index) => ({ chatID: 'cap-chat', chat: '案件', id: `m${index}`,
    ts: new Date(Date.parse('2026-12-15T09:00:00+09:00') + index * 1000).toISOString(), fromKim: false, text: '承認をお願いします' }));
  const state = { version: 3, items: {}, incidents: [], seen: [], cursors: {} };
  await processBatch(messages, { state, now: Date.parse('2026-12-15T10:00:00+09:00'), config: CONFIG, reports: dir, deps: { decisions } });
  assert.equal(calls, 40);
  assert.equal(state.seen.length, 40);
  assert.equal(state.cursors['cap-chat'].id, 'm39');
  assert.equal(state.deferredCount, 5);
  assert.match(renderStatus(state, false), /判定保留: 5件/);
  const selected = selectRunMessages([
    { id: 'old', ts: '2026-12-15T09:29:59+09:00' },
    { id: 'edge', ts: '2026-12-15T09:30:00+09:00' },
    { id: 'new', ts: '2026-12-15T09:59:00+09:00' },
  ], { initial: true, now: '2026-12-15T10:00:00+09:00', lookbackMinutes: CONFIG.initialLookbackMinutes });
  assert.deepEqual(selected.map(x => x.id), ['edge', 'new']);
});

test('月末でも翌朝の前倒し判定が壊れない', () => {
  const item = { firstSeenAt: '2026-01-31T12:00:00+09:00', deadlineAt: '2026-02-01T04:00:00+09:00' };
  assert.equal(shouldAdvance(item, Date.parse('2026-01-31T22:30:00+09:00'), CONFIG), true);
});

test('LLMは一次失敗時だけ二次へ進み、発言ID単位でキャッシュする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-cache-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let primary = 0, secondary = 0;
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile: path.join(dir, 'cache.json'),
    llm: async () => { primary++; throw new Error('down'); },
    llm2: async () => { secondary++; return JSON.stringify(askVerdict); } });
  const message = { ...FIX[0], fromKim: false };
  assert.equal((await decisions.analyze(message)).isAsk, true);
  assert.equal((await decisions.analyze(message)).isAsk, true);
  assert.deepEqual([primary, secondary], [1, 1]);
});

test('LLM上限はキャッシュ命中を数えず、未キャッシュ判定だけを数える', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-cache-cap-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cacheFile = path.join(dir, 'cache.json');
  const cached = Object.fromEntries(Array.from({ length: 45 }, (_, index) => [`cached-${index}`, { 'v2:analysis': { isAsk: false, isProgressQuestion: false, items: [] } }]));
  fs.writeFileSync(cacheFile, JSON.stringify(cached));
  let calls = 0;
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile, maxCalls: 1,
    llm: async () => { calls++; return '{"isAsk":false,"isProgressQuestion":false,"items":[]}'; },
    llm2: async () => { throw new Error('unexpected fallback'); } });
  for (let index = 0; index < 45; index++) {
    const verdict = await decisions.analyze({ chatID: 'cache-chat', id: `cached-${index}`, ts: '2026-12-15T09:00:00+09:00', fromKim: false, text: '承認をお願いします' });
    assert.equal(verdict.isAsk, false);
  }
  assert.equal(calls, 0);
  assert.equal(decisions.usage().calls, 0);
  await decisions.analyze({ chatID: 'cache-chat', id: 'uncached', ts: '2026-12-15T09:01:00+09:00', fromKim: false, text: '承認をお願いします' });
  assert.equal(calls, 1);
  assert.equal(decisions.usage().calls, 1);
});

test('台帳登録報告は LLM が非依頼としても番号ごとに登録済みの承認待ちにする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-ledger-rule-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'ledger-chat', chatName: '金さん', id: 'ledger-99', ts: '2026-12-15T08:00:00+09:00', fromKim: false,
    text: 'EC-019-004（差し替え版）：承認待ち台帳へ #99 として全文登録しました。対象は push・PR・マージ・本番デプロイと権限付与で、期限は12月16日 18:00。' };
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile: path.join(dir, 'cache.json'),
    llm: async () => '{"isAsk":false,"isProgressQuestion":false,"items":[]}', llm2: async () => { throw new Error('unexpected fallback'); } });
  const analysis = await decisions.analyze(message);
  assert.equal(analysis.isAsk, true);
  const state = { version: 3, items: {}, incidents: [], seen: [], cursors: {} };
  await processBatch([message], { state, now: Date.parse('2026-12-15T08:01:00+09:00'), config: CONFIG, reports: dir, deps: { decisions } });
  const [item] = Object.values(state.items);
  assert.ok(item);
  assert.equal(item.ledgerRef, '#99');
  assert.equal(item.deadlineAt, '2026-12-16T09:00:00.000Z');
  assert.equal(item.registration, 'registered');
});

test('replay は同じエンジンで登録漏れ・前倒し投稿・事故候補・解決を記録する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-chat-watch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = await replay({ messages: FIX, corpus: path.join(dir, 'unused.json'), from: '2026-12-14T16:25:00+09:00',
    to: '2026-12-15T08:00:00+09:00', step: 5, out: dir, config: CONFIG, deps: { decisions: fakeDecisions() } });
  const item = result.items[0];
  assert.equal(item.registration, 'missing');
  assert.equal(item.status, 'resolved');
  assert.equal(result.state.incidents.length, 1);
  assert.equal(result.events.filter(x => x.type === 'registration-missing').length, 1);
  assert.equal(result.events.filter(x => x.type === 'chat-post' && x.at.startsWith('2026-12-14T13:')).length, 1);
  assert.ok(fs.readFileSync(path.join(dir, 'summary.md'), 'utf8').includes('承認待ち全件'));
});

test('replay は初回 lookback を使わず期間の前半から未処理発言を古い順に処理する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-replay-lookback-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const messages = [
    { chatID: 'same-chat', chatName: '制作案件', id: 'before', ts: '2026-12-15T09:59:59+09:00', fromKim: false, text: '期間前の確認です' },
    { chatID: 'same-chat', chatName: '制作案件', id: 'early', ts: '2026-12-15T10:01:00+09:00', fromKim: false, text: '備品購入の承認をお願いします' },
    { chatID: 'same-chat', chatName: '制作案件', id: 'later', ts: '2026-12-15T10:04:00+09:00', fromKim: false, text: '後続の確認です' },
  ];
  const primed = [];
  const decisions = {
    ...fakeDecisions(),
    async prime(rows) { primed.push(...rows.map(row => row.id)); },
    async analyze(message) {
      if (message.id === 'early') return askVerdict;
      return { isAsk: false, isProgressQuestion: false, items: [] };
    },
    async resolves() { return { match: false }; },
  };
  const result = await replay({ messages, corpus: path.join(dir, 'unused.json'), from: '2026-12-15T10:00:00+09:00',
    to: '2026-12-15T10:05:00+09:00', step: 5, out: dir, config: CONFIG, deps: { decisions } });
  assert.deepEqual(primed, ['early', 'later']);
  assert.deepEqual(result.state.seen, ['same-chat:before', 'same-chat:early', 'same-chat:later']);
  assert.ok(result.events.some(event => event.type === 'ask-detected' && event.messageId === 'early'));
});

test('期限なしは段階3投稿2回、push3回、72時間で見張り終了', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-cap-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const verdict = { ...askVerdict, items: [{ ...askVerdict.items[0], kind: 'other', arrivalAt: null }] };
  const decisions = { ...fakeDecisions(), async analyze(message) { return message.id === 'a1' ? verdict : { isAsk: false, isProgressQuestion: false, items: [] }; },
    async resolves() { return { match: false }; } };
  const result = await replay({ messages: [FIX[0]], corpus: path.join(dir, 'unused.json'), from: FIX[0].ts,
    to: '2026-12-17T17:00:00+09:00', step: 60, out: dir, config: CONFIG, deps: { decisions } });
  const item = result.items[0];
  assert.equal(item.status, 'watch-ended');
  assert.ok((item.actionCounts.s2 || 0) <= 3);
  assert.ok((item.actionCounts.s3 || 0) <= 2);
  assert.ok(result.events.some(x => x.type === 'watch-ended'));
});

test('resolve は --by 無しを拒否する', async () => {
  assert.equal(await main(['resolve', 'AW-CHAT-deadbeef'], { env: { APPROVAL_CHAT_WATCH_REPORTS: os.tmpdir() } }), 1);
});
