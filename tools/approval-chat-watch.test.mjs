import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askCandidate, chatAwId, normalizeExtractedItem, shouldAdvance } from './lib/approval-chat-watch.mjs';
import { createDecisionEngine, replay, main } from './approval-chat-watch.mjs';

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
