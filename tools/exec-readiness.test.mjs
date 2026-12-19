import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  detect, createCard, readinessDeadline, checkCard, promiseLine,
  EXEC_ITEMS, EXEC_KINDS,
} from './lib/exec-readiness.mjs';
import { parseLedger } from './promise-watch.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(__dirname, 'exec-readiness.mjs');

// 12/18 給与の流れ: 10:55 着手・15:00 締切 → 準備期限 13:00
const CREATED = '2026-12-18T10:55:00+09:00';
const CUTOFF = '2026-12-18T15:00:00+09:00';
const AT = iso => new Date(Date.parse(iso));

const baseCard = () => createCard({
  title: 'ラハイナ11月分給与の振込',
  kind: 'transfer',
  cutoffAt: CUTOFF,
  createdAt: CREATED,
});

function tempDir(t, prefix = 'exec-readiness-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// --- readinessDeadline ---

test('readinessDeadline: 10:55着手・15:00締切 → 13:00（max(2時間, 245分×0.2=49分)）', () => {
  const deadline = readinessDeadline(baseCard());
  assert.equal(deadline.getTime(), Date.parse('2026-12-18T13:00:00+09:00'));
});

test('readinessDeadline: 締刻10時間前など長期間のときは締切の20%を引く（2時間より長い方）', () => {
  const card = createCard({ title: 'x', kind: 'submit', cutoffAt: '2026-12-18T18:00:00+09:00', createdAt: '2026-12-18T06:00:00+09:00' });
  // (18:00-06:00)=12時間 ×0.2=2時間24分 → max(2時間, 2時間24分)=2時間24分 → 15:36
  assert.equal(readinessDeadline(card).getTime(), Date.parse('2026-12-18T15:36:00+09:00'));
});

test('readinessDeadline: 当日遅く着手しても createdAt+60分を下回らない（当日着手の救済）', () => {
  const card = createCard({ title: 'x', kind: 'transfer', cutoffAt: '2026-12-18T15:00:00+09:00', createdAt: '2026-12-18T14:40:00+09:00' });
  // 15:00−2時間=13:00 は createdAt+60分=15:40 より前 → 15:40
  assert.equal(readinessDeadline(card).getTime(), Date.parse('2026-12-18T15:40:00+09:00'));
});

// --- detect ---

test('detect: 「本日はラハイナ11月分給与の支払日」→ target true・kind transfer', () => {
  const result = detect('本日はラハイナ11月分給与の支払日です。');
  assert.equal(result.target, true);
  assert.equal(result.kind, 'transfer');
  assert.equal(result.dateHint, '本日');
});

test('detect: 日付の語が無ければ target false（期限の無い実行語だけでは拾わない）', () => {
  assert.equal(detect('先月分の給与計算をまとめました。').target, false);
});

test('detect: 実行の語が無ければ target false（日付だけでは拾わない）', () => {
  assert.equal(detect('明日はチームの定例会です。').target, false);
});

test('detect: 種類ごとに kind を付ける（提出・送信・発注）', () => {
  assert.equal(detect('本日中に提出をお願いします。').kind, 'submit');
  assert.equal(detect('明日の朝、報告書を送信します。').kind, 'send');
  assert.equal(detect('18日に入荷分の発注を確定します。').kind, 'order');
});

// --- createCard / checkCard ---

test('createCard: 6項目が全部 todo で amount が variants を持てる形で作られる', () => {
  const card = baseCard();
  assert.deepEqual(Object.keys(card.items), EXEC_ITEMS);
  for (const key of EXEC_ITEMS) {
    assert.equal(card.items[key].status, 'todo');
  }
  assert.equal(card.items.amount.variants, null);
});

test('checkCard: init 直後（10:55）は todo 6件で不合格・overdue false', () => {
  const result = checkCard(baseCard(), AT('2026-12-18T10:55:00+09:00'));
  assert.equal(result.ok, false);
  assert.equal(result.missing.length, 6);
  assert.equal(result.overdue, false);
});

test('checkCard: 13:05 に reach・balance が todo のままなら overdue true', () => {
  const card = baseCard();
  card.items.reach = { status: 'todo', at: null, how: null, note: null };
  card.items.humanStep = { status: 'human', at: null, how: null, note: 'PayPayアプリの承認画面でOTP入力を求められた' };
  card.items.payee = { status: 'done', at: '2026-12-18T11:20:00+09:00', how: null, note: '振込先は015の振込準備シートどおり' };
  card.items.amount = { status: 'done', at: '2026-12-18T11:30:00+09:00', how: null, note: '給与明細どおり', variants: [{ label: '通常分', total: 123456 }, { label: '手数料込み', total: 123666 }] };
  card.items.balance = { status: 'todo', at: null, how: null, note: null };
  card.items.cutoff = { status: 'done', at: '2026-12-18T11:35:00+09:00', how: null, note: '15:00締切を015の振込準備シートで再確認した' };
  const result = checkCard(card, AT('2026-12-18T13:05:00+09:00'));
  assert.equal(result.ok, false);
  assert.equal(result.missing.length, 2);
  assert.ok(result.missing.some(m => m.startsWith('reach:')));
  assert.ok(result.missing.some(m => m.startsWith('balance:')));
  assert.equal(result.overdue, true);
});

test('checkCard: 全部 done＋humanStep human（note あり）なら合格', () => {
  const card = baseCard();
  card.items.reach = { status: 'done', at: '2026-12-18T12:40:00+09:00', how: 'PayPay銀行の残高確認画面', note: '保存ログインで開けた' };
  card.items.humanStep = { status: 'human', at: null, how: null, note: '振込4件の承認をPayPayアプリのワンタイムパスワード入力画面で行う' };
  card.items.payee = { status: 'done', at: '2026-12-18T11:20:00+09:00', how: null, note: '振込先は015の振込準備シートどおり' };
  card.items.amount = { status: 'done', at: '2026-12-18T11:30:00+09:00', how: null, note: '給与明細どおり', variants: [{ label: '通常分', total: 123456 }, { label: '手数料込み', total: 123666 }] };
  card.items.balance = { status: 'done', at: '2026-12-18T12:45:00+09:00', how: null, note: '残高は支払額の3倍以上ある' };
  card.items.cutoff = { status: 'done', at: '2026-12-18T11:35:00+09:00', how: null, note: '15:00締切を015の振込準備シートで再確認した' };
  const result = checkCard(card, AT('2026-12-18T12:50:00+09:00'));
  assert.equal(result.ok, true);
  assert.equal(result.overdue, false);
  assert.deepEqual(result.warnings, []);
});

test('checkCard: amount の variants が1件なら「分岐が1通りだけ」を警告（不足ではない）', () => {
  const card = baseCard();
  card.items.reach = { status: 'done', at: '2026-12-18T12:40:00+09:00', how: '残高確認画面', note: '保存ログインで開けた' };
  card.items.humanStep = { status: 'human', at: null, how: null, note: 'アプリ承認画面で止まる' };
  card.items.payee = { status: 'done', at: null, how: null, note: 'シートどおり' };
  card.items.amount = { status: 'done', at: null, how: null, note: '明細どおり', variants: [{ label: '通常分のみ', total: 123456 }] };
  card.items.balance = { status: 'done', at: null, how: null, note: '十分ある' };
  card.items.cutoff = { status: 'done', at: null, how: null, note: '再確認済み' };
  const result = checkCard(card, AT('2026-12-18T12:50:00+09:00'));
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 1);
  assert.ok(result.warnings[0].includes('分岐が1通りだけ'));
});

test('checkCard: human は humanStep 以外の項目では不可（本人の一点は humanStep にだけ置く）', () => {
  const card = baseCard();
  card.items.reach = { status: 'human', at: null, how: null, note: '本人しか開けない' };
  const result = checkCard(card, AT('2026-12-18T12:50:00+09:00'));
  assert.ok(result.missing.some(m => m.startsWith('reach:')));
});

test('checkCard: humanStep が human で note（止まった画面）が空なら不足', () => {
  const card = baseCard();
  card.items.reach = { status: 'done', at: null, how: '残高確認画面', note: '開けた' };
  card.items.humanStep = { status: 'human', at: null, how: null, note: '' };
  card.items.payee = { status: 'done', at: null, how: null, note: 'シートどおり' };
  card.items.amount = { status: 'done', at: null, how: null, note: '明細どおり' };
  card.items.balance = { status: 'done', at: null, how: null, note: '十分ある' };
  card.items.cutoff = { status: 'done', at: null, how: null, note: '再確認済み' };
  const result = checkCard(card, AT('2026-12-18T12:50:00+09:00'));
  assert.equal(result.ok, false);
  assert.ok(result.missing.some(m => m.startsWith('humanStep:')));
});

test('checkCard: reach が done で how（到達点の画面名）が空なら不足', () => {
  const card = baseCard();
  card.items.reach = { status: 'done', at: null, how: '', note: '開けた' };
  const result = checkCard(card, AT('2026-12-18T12:50:00+09:00'));
  assert.ok(result.missing.some(m => m.startsWith('reach:')));
});

// --- promiseLine（約束台帳への1行） ---

test('promiseLine: promise-watch の parseLedger で読み戻せる（期限は readinessDeadline）', () => {
  const card = baseCard();
  const line = promiseLine(card);
  assert.ok(line.startsWith(`| P-${card.id} |`), line);
  const ledger = [
    '| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |',
    '|---|---|---|---|---|---|---|---|',
    line,
  ].join('\n');
  const rows = parseLedger(ledger);
  assert.equal(rows.length, 1, line);
  const [row] = rows;
  assert.equal(row.promiseId, `P-${card.id}`);
  assert.equal(row.targetId, card.id);
  assert.equal(row.deadline, Date.parse('2026-12-18T13:00:00+09:00'), '期限は readinessDeadline（13:00）');
  assert.equal(row.deadlineRaw, '2026-12-18 13:00');
  assert.ok(row.executorDetail.includes(card.id));
  assert.ok(row.executorDetail.includes('6項目'));
});

// --- CLI ---

test('CLI init: 6項目 todo のカードを作り、promise 行を標準出力する', t => {
  const dir = tempDir(t);
  const out = path.join(dir, 'card.json');
  const run = spawnSync(process.execPath, [cli, 'init',
    '--title', 'ラハイナ11月分給与の振込', '--kind', 'transfer',
    '--cutoff', CUTOFF, '--out', out, '--now', CREATED], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const card = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(Object.keys(card.items), EXEC_ITEMS);
  for (const key of EXEC_ITEMS) assert.equal(card.items[key].status, 'todo');
  const line = run.stdout.split(/\r?\n/).find(l => l.startsWith('| P-'));
  assert.ok(line, run.stdout);
  const rows = parseLedger(`| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |\n|---|---|---|---|---|---|---|\n${line}\n`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].deadline, Date.parse('2026-12-18T13:00:00+09:00'));
});

test('CLI check: init 直後（10:55）は todo 6件で exit 2・overdue 表示なし', t => {
  const dir = tempDir(t);
  const out = path.join(dir, 'card.json');
  const init = spawnSync(process.execPath, [cli, 'init',
    '--title', 'ラハイナ11月分給与の振込', '--kind', 'transfer',
    '--cutoff', CUTOFF, '--out', out, '--now', CREATED], { encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  const run = spawnSync(process.execPath, [cli, 'check', '--card', out, '--now', '2026-12-18T10:55:00+09:00'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.ok(run.stdout.includes('不足 6件'), run.stdout);
  assert.ok(!run.stdout.includes('準備期限超過'), run.stdout);
});

test('CLI check: 13:05 に不足があれば準備期限超過として exit 2', t => {
  const dir = tempDir(t);
  const cardFile = path.join(dir, 'card.json');
  const card = baseCard();
  card.items.reach = { status: 'done', at: null, how: '残高確認画面', note: '保存ログインで開けた' };
  card.items.humanStep = { status: 'human', at: null, how: null, note: 'アプリ承認画面でOTPを求められた' };
  card.items.payee = { status: 'done', at: null, how: null, note: 'シートどおり' };
  card.items.amount = { status: 'done', at: null, how: null, note: '明細どおり', variants: [{ label: '通常分', total: 123456 }, { label: '手数料込み', total: 123666 }] };
  card.items.balance = { status: 'todo', at: null, how: null, note: null };
  card.items.cutoff = { status: 'done', at: null, how: null, note: '再確認済み' };
  fs.writeFileSync(cardFile, JSON.stringify(card, null, 2) + '\n', 'utf8');
  const run = spawnSync(process.execPath, [cli, 'check', '--card', cardFile, '--now', '2026-12-18T13:05:00+09:00'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.ok(run.stdout.includes('準備期限超過'), run.stdout);
});

test('CLI check: 全部 done＋humanStep human（note あり）なら exit 0', t => {
  const dir = tempDir(t);
  const cardFile = path.join(dir, 'card.json');
  const card = baseCard();
  card.items.reach = { status: 'done', at: null, how: 'PayPay銀行の残高確認画面', note: '保存ログインで開けた' };
  card.items.humanStep = { status: 'human', at: null, how: null, note: '振込4件の承認をワンタイムパスワード入力画面で行う' };
  card.items.payee = { status: 'done', at: null, how: null, note: 'シートどおり' };
  card.items.amount = { status: 'done', at: null, how: null, note: '明細どおり', variants: [{ label: '通常分', total: 123456 }, { label: '手数料込み', total: 123666 }] };
  card.items.balance = { status: 'done', at: null, how: null, note: '十分ある' };
  card.items.cutoff = { status: 'done', at: null, how: null, note: '再確認済み' };
  fs.writeFileSync(cardFile, JSON.stringify(card, null, 2) + '\n', 'utf8');
  const run = spawnSync(process.execPath, [cli, 'check', '--card', cardFile, '--now', '2026-12-18T12:50:00+09:00'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok(run.stdout.includes('合格'), run.stdout);
});

test('CLI detect: 「本日はラハイナ11月分給与の支払日」→ target true・kind transfer', t => {
  const dir = tempDir(t);
  const textFile = path.join(dir, 'text.md');
  fs.writeFileSync(textFile, '本日はラハイナ11月分給与の支払日です。\n', 'utf8');
  const run = spawnSync(process.execPath, [cli, 'detect', '--text-file', textFile], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const parsed = JSON.parse(run.stdout);
  assert.equal(parsed.target, true);
  assert.equal(parsed.kind, 'transfer');
});

test('CLI init: 書式外の kind は exit 2', () => {
  const run = spawnSync(process.execPath, [cli, 'init',
    '--title', 'x', '--kind', 'payment', '--cutoff', CUTOFF, '--out', 'unused.json'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.ok(run.stderr.includes(EXEC_KINDS.join('|')), run.stderr);
});
