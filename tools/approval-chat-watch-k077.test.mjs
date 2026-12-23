import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { processBatch } from './approval-chat-watch.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'approval-chat-watch.json')));

const TLDV_TEXT = `## 6. 予算とスケジュール
予算は100万円までに抑えるよう求められており、見積もり内容の調整が必要です。17日のミーティングで判断される予定です。
- 見積もりは17日のミーティングに向けて、17日の11時までに提出される予定である。[46:05]
- 加藤氏は、経営指針の一式を依頼する場合、表彰などの部分を削ると少し費用が浮くことを伝えた。[42:24]
## 8. アクションアイテム
- [ ] 金氏は、見積もりのプランをまとめて17日の会議前に加藤氏へ提出する。[51:52]
- [ ] 加藤氏は、17日のミーティングで経営指針映像とスライドの予算を提示する。[41:34]`;

function fakeDecisions() {
  return {
    async analyze() { return { isAsk: false, isProgressQuestion: false, items: [] }; },
    async resolves() { return { match: false }; },
    async registers() { return { match: false }; },
    async linksProgress() { return { match: false }; },
  };
}

function seededState() {
  return { version: 4, items: {}, incidents: [], seen: [], cursors: {}, postsPerDay: {} };
}

function k077Deps() {
  return {
    decisions: fakeDecisions(),
    resolveOriginal: async (ref) => ref && ref.kind === 'tldv' ? { found: true, text: TLDV_TEXT } : { found: false },
    premiseJudge: async () => 'CONTRADICTED',
  };
}

function readEvents(dir) {
  const file = path.join(dir, 'approval-chat-watch', 'events.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
}

function readPush(dir) {
  const outbox = path.join(dir, 'push-outbox');
  if (!fs.existsSync(outbox)) return '';
  return fs.readdirSync(outbox).map(name => fs.readFileSync(path.join(outbox, name), 'utf8')).join('\n');
}

const PREMISE_MESSAGE = { chatID: 'k077-chat', chatName: 'ふわ', id: 'k077-1', ts: '2026-12-16T23:21:00+09:00', fromKim: false,
  text: 'SNT様見積の確認依頼です。佐藤優奈さんの案1：表彰映像は外し、表彰式は17日の打合せで相談する。推奨：案1' };

test('K-077 前提照合: 他者の案を含む投稿で premise-source-check ok=false が1件・pushも1回・再実行で増えない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-k077-premise-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = seededState();
  await processBatch([PREMISE_MESSAGE], { state, now: Date.parse(PREMISE_MESSAGE.ts), config: CONFIG, reports: dir, deps: k077Deps() });
  await processBatch([PREMISE_MESSAGE], { state, now: Date.parse(PREMISE_MESSAGE.ts) + 60000, config: CONFIG, reports: dir, deps: k077Deps() });
  const events = readEvents(dir).filter(row => row.type === 'premise-source-check');
  assert.equal(events.length, 1);
  assert.equal(events[0].ok, false);
  assert.deepEqual(events[0].interim, [{ id: 'K-077', passed: false }]);
  const push = readPush(dir);
  assert.equal((push.match(/【差し戻し・前提照合 K-077】/g) || []).length, 1);
  assert.match(push, /書き方の例:/);
  assert.equal(state.k077Stats.total, 1);
  assert.equal(state.k077Stats.rejected, 1);
});

test('K-077 訂正の冒頭: 金さんの指摘への応答が訂正なのに冒頭文が無いと correction-head-check ok=false', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-k077-corr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const messages = [
    { chatID: 'k077-chat', chatName: 'ふわ', id: 'k077-1', ts: '2026-12-16T23:21:00+09:00', fromKim: false, text: PREMISE_MESSAGE.text },
    { chatID: 'k077-chat', chatName: '金', id: 'k077-2', ts: '2026-12-17T00:13:00+09:00', fromKim: true,
      text: '加藤さんとまた打ち合わせすることになってるの？違うよね' },
    { chatID: 'k077-chat', chatName: 'ふわ', id: 'k077-3', ts: '2026-12-17T00:16:00+09:00', fromKim: false,
      text: '確認しました。17日はSNT様の社内会議で、当社の打合せではありません。案1の前提を差し替えます。' },
  ];
  const state = seededState();
  await processBatch(messages, { state, now: Date.parse('2026-12-17T00:16:00+09:00'), config: CONFIG, reports: dir, deps: k077Deps() });
  const events = readEvents(dir).filter(row => row.type === 'correction-head-check');
  assert.equal(events.length, 1);
  assert.equal(events[0].ok, false);
  assert.equal(events[0].messageId, 'k077-3');
  const push = readPush(dir);
  assert.match(push, /【差し戻し・訂正の冒頭 K-077】/);
  assert.match(push, /冒頭文の例:/);
});

test('K-077 訂正の冒頭: 誤・正・根拠のある訂正は correction-head-check ok=true で訂正の差し戻しのpushなし', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-k077-corr-ok-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const messages = [
    { chatID: 'k077-chat', chatName: 'ふわ', id: 'k077-1', ts: '2026-12-16T23:21:00+09:00', fromKim: false, text: PREMISE_MESSAGE.text },
    { chatID: 'k077-chat', chatName: '金', id: 'k077-2', ts: '2026-12-17T00:13:00+09:00', fromKim: true,
      text: '加藤さんとまた打ち合わせすることになってるの？違うよね' },
    { chatID: 'k077-chat', chatName: 'ふわ', id: 'k077-3', ts: '2026-12-17T00:16:00+09:00', fromKim: false,
      text: '私（ふわ）の12/16 23:21の報告は間違っていました。誤：17日に当社とSNT様の打合せがある／正：17日はSNT様の社内会議で、当社は11時までに見積を出すだけ。根拠：tl;dv 12/15 打合せ記録。' },
  ];
  const state = seededState();
  await processBatch(messages, { state, now: Date.parse('2026-12-17T00:16:00+09:00'), config: CONFIG, reports: dir, deps: k077Deps() });
  const events = readEvents(dir).filter(row => row.type === 'correction-head-check');
  assert.equal(events.length, 1);
  assert.equal(events[0].ok, true);
  assert.equal(events[0].messageId, 'k077-3');
  const push = readPush(dir);
  assert.doesNotMatch(push, /【差し戻し・訂正の冒頭 K-077】/);
});

test('K-077: 他者の案も訂正も無い普通のふわの投稿では K-077 の event なし', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-k077-none-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'k077-chat', chatName: 'ふわ', id: 'k077-9', ts: '2026-12-16T10:00:00+09:00', fromKim: false,
    text: '本日の倉庫の棚卸しが完了しました。結果は台帳に記録済みです。' };
  const state = seededState();
  await processBatch([message], { state, now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: k077Deps() });
  const events = readEvents(dir);
  assert.equal(events.filter(row => row.type === 'premise-source-check').length, 0);
  assert.equal(events.filter(row => row.type === 'correction-head-check').length, 0);
  assert.equal(state.k077Stats.total, 0);
  assert.equal(state.k077Stats.rejected, 0);
});
