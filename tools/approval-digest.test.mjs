import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyAnswers, buildDigest, collectPlanRows, main, parseAnswers } from './approval-digest.mjs';

const headers = ['No', '打ち手', '事業', '見込み利益（来期、推計）', '担当（実行）', '金さんの作業（承認だけ）', 'KPI', '期限', '状態', '証拠'];
const planRows = [headers,
  ['1', '高利益施策', 'A', '30,000,000円', '', '契約を承認', '', '2026-12-30', '承認待ち', 'https://example.test/a'],
  ['2', '対象外', 'B', '99,000,000円', '', '確認', '', '2026-12-24', '実行中', 'https://example.test/b'],
];

test('4源を集約し、利益降順から期限順に並べる', () => {
  const digest = buildDigest({ planRows,
    inboxItems: [{ id: 'KI-1', kind: 'ask', status: 'open', text: '通常の判断', due: '2026-12-24' }],
    ledger: { items: [{ id: 'FL-1', status: '承認待ち', title: '台帳判断', dueAt: '2026-12-25' }] },
    approvalItems: { x: { id: 'AW-1', status: 'open', title: 'フィード判断', nextKim: '実施を承認' } },
    date: '2026-12-24', now: new Date('2026-12-24T00:00:00Z'), max: 4 });
  assert.equal(digest.total, 4);
  assert.deepEqual(digest.items.map(item => item.source), ['A', 'B', 'C', 'D']);
  assert.equal(digest.items[0].profit, 30_000_000);
});

test('番号は裸の算用数字で、括弧付き数字を使わない', () => {
  const digest = buildDigest({ planRows, date: '2026-12-24' });
  assert.match(digest.markdown, /^1 /m);
  assert.doesNotMatch(digest.markdown, /[（(]\d+[）)]|[①-⑳]/u);
  assert.match(digest.markdown, /返事の例: 「1 はい 2 いいえ 3 保留」/);
});

test('--answer形式を解析し、源ごとの処理へ振り分ける', async () => {
  assert.deepEqual(parseAnswers('1 はい 2 いいえ 3 保留'), [
    { number: 1, answer: 'はい' }, { number: 2, answer: 'いいえ' }, { number: 3, answer: '保留' },
  ]);
  const calls = [];
  const digest = { date: '2026-12-24', items: [
    { number: 1, source: 'B', sourceId: 'KI-1', ids: ['KI-1', 'KI-2'], title: 'inbox' },
    { number: 2, source: 'D', sourceId: 'AW-1', title: 'feed' },
    { number: 3, source: 'A', sourceId: '1', title: 'sheet' },
  ] };
  await applyAnswers(digest, '1 はい 2 いいえ 3 保留', {
    answerInbox: async (id, answer) => calls.push(['B', id, answer]),
    resolveApproval: async (id, answer) => calls.push(['D', id, answer]),
    appendAnswer: async row => calls.push(['log', row.sourceId, row.answer]),
  });
  assert.deepEqual(calls, [['B', 'KI-1', 'はい'], ['B', 'KI-2', 'はい'], ['D', 'AW-1', 'いいえ'], ['log', '1', '保留']]);
});

test('源Aは状態に承認待ちを含む行だけ拾う', () => {
  const items = collectPlanRows(planRows);
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceId, '1');
  assert.equal(items[0].reference, 'https://example.test/a');
  assert.equal(items[0].question, '打ち手1「高利益施策」: 契約を承認 を承認しますか');
});

test('源Aの承認対象がない行は本番マージの承認を聞く', () => {
  const rows = [headers, ['8', '長い打ち手名', 'A', '1円', '', 'なし（本番マージ時のみ承認）', '', '', '承認待ち', 'evidence']];
  assert.equal(collectPlanRows(rows)[0].question, '本番マージを承認しますか');
});

test('kim-inboxの機械通知を除き同じ先頭28字をまとめる', () => {
  const repeated = 'これは二十八文字を超える同一タイトルの承認判断依頼です';
  const digest = buildDigest({ inboxItems: [
    { id: 'x', kind: 'ask', status: 'open', text: repeated + ' A' },
    { id: 'y', kind: 'ask', status: 'open', text: repeated + ' B' },
    { id: 'z', kind: 'ask', status: 'open', text: '返信案（未送信）: 除外' },
  ] });
  assert.equal(digest.total, 1);
  assert.deepEqual(digest.items[0].ids, ['x', 'y']);
  assert.match(digest.items[0].title, /同じ件 2 件/);
  assert.match(digest.items[0].question, /: はい／いいえで答えてください$/);
});

test('源CはID・宛先・状態理由で問いを作り、危険語を含む源B〜Dは要確認にする', () => {
  const digest = buildDigest({
    inboxItems: [{ id: 'KI-1', kind: 'ask', status: 'open', text: '取引先へ送信する案' }],
    ledger: { items: [{ id: 'FL-9', to: '佐藤さん', status: '承認待ち', statusReason: '見積内容の確認', dueAt: '2026-12-25' }] },
    approvalItems: { x: { id: 'AW-1', status: 'open', nextKim: '契約書を確認' } },
    now: new Date('2026-12-24T00:00:00Z'), max: 3,
  });
  const ledger = digest.items.find(item => item.source === 'C');
  assert.equal(ledger.question, 'FL-9（佐藤さん）: 見積内容の確認 を進めてよいですか');
  assert.match(digest.markdown, /取引先へ送信する案.*推奨: 要確認/);
  assert.match(digest.markdown, /FL-9.*推奨: はい/);
  assert.match(digest.markdown, /契約書を確認.*推奨: 要確認/);
});

test('--register-inboxは同日の既存項目を更新しない', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-digest-test-'));
  try {
    const dir = path.join(home, '.claude', 'approval-digest');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '2026-12-24.md'), 'digest\n');
    let added = false;
    const result = await main(['--register-inbox', '--date', '2026-12-24'], {
      home, stdout: () => {}, listInbox: () => [{ id: 'existing', dedupeKey: 'approval-digest-2026-12-24' }],
      addInbox: async () => { added = true; },
    });
    assert.equal(result.id, 'existing');
    assert.equal(added, false);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
