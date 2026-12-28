// 事故#103（既知の銀行振込能力境界を示さず、9件の入力を人へ渡した）の再発防止。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectPcOpAsks, evaluateGroboRoute, parseEntryRoutes } from './lib/grobo-route-check.mjs';
import { findLimits } from './lib/ai-capability-limits.mjs';
import { detect, createCard, checkCard } from './lib/exec-readiness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(__dirname, 'grobo-route-check.mjs');
const goodLines = [
  '【AI不可】ブラウザ担当 結果: 不可 16:20 銀行画面では振込入力機能を利用できなかった',
  '【代替】一括ファイル 結果: 9件を一括CSVにまとめた',
  '【人の作業】1回 3分 CSVのアップロードと承認',
].join('\n');

function tempFile(t, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k103-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'draft.md');
  fs.writeFileSync(file, text, 'utf8');
  return file;
}
function runCli(t, text) { return spawnSync(process.execPath, [cli, '--file', tempFile(t, text)], { encoding: 'utf8' }); }
function codes(text) { return evaluateGroboRoute(text).findings.map(f => f.code); }

test('#103再現: 9件を入れてくださいはAI不可欠落・一括欠落・CLI exit 2', t => {
  const text = '未払い請求書9件の振込先です。上から順に入れてください。';
  const result = evaluateGroboRoute(text);
  assert.equal(result.ok, false);
  assert.ok(codes(text).includes('ENTRY_AI_BLOCKED_MISSING'));
  assert.ok(codes(text).includes('ENTRY_BULK_NO_BATCH'));
  const run = runCli(t, text);
  assert.equal(run.status, 2);
  assert.match(run.stdout, /作業の代行: 差し戻し/);
  assert.match(run.stdout, /代わりにできること/);
});

test('3行が揃った文は合格・CLI exit 0', t => {
  const text = `未払い請求書9件を入力してください。\n${goodLines}`;
  assert.equal(evaluateGroboRoute(text).ok, true);
  assert.equal(runCli(t, text).status, 0);
  const parsed = parseEntryRoutes(text);
  assert.equal(parsed.aiBlocked.length, 1);
  assert.equal(parsed.alternatives.length, 1);
  assert.deepEqual(parsed.humanEffort[0], { raw: '【人の作業】1回 3分 CSVのアップロードと承認', body: '1回 3分 CSVのアップロードと承認', times: 1, minutes: 3, what: 'CSVのアップロードと承認' });
});

test('AI不可なし', () => assert.ok(codes(`入力してください。\n【代替】入力表 結果: 作成済み\n【人の作業】1回 2分 転記`).includes('ENTRY_AI_BLOCKED_MISSING')));
test('AI不可の理由が短い', () => assert.ok(codes(`入力してください。\n【AI不可】ブラウザ担当 結果: 不可 16:20 不可\n【代替】入力表 結果: 作成済み\n【人の作業】1回 2分 転記`).includes('ENTRY_AI_BLOCKED_WEAK')));
test('代替なし', () => assert.ok(codes(`入力してください。\n【AI不可】ブラウザ担当 結果: 拒否 16:20 銀行側の権限制限で入力画面を開けなかった\n【人の作業】1回 2分 転記`).includes('ENTRY_ALT_MISSING')));
test('人の作業なし', () => assert.ok(codes(`入力してください。\n【AI不可】ブラウザ担当 結果: 止まった 16:20 銀行側の権限制限で入力画面を開けなかった\n【代替】入力表 結果: 作成済み`).includes('ENTRY_EFFORT_MISSING')));
test('9件で代替に一括がない', () => assert.ok(codes(`請求9件を入力してください。\n【AI不可】ブラウザ担当 結果: 不可 16:20 銀行側の権限制限で入力画面を開けなかった\n【代替】入力表 結果: 作成済み\n【人の作業】1回 2分 転記`).includes('ENTRY_BULK_NO_BATCH')));
test('2件は一括なしでも合格', () => {
  const text = `請求2件を入力してください。\n【AI不可】ブラウザ担当 結果: 不可 16:20 銀行側の権限制限で入力画面を開けなかった\n【代替】入力表 結果: 作成済み\n【人の作業】1回 2分 転記`;
  assert.equal(evaluateGroboRoute(text).ok, true);
});

for (const word of ['入力して', '打ち込んで', '転記して', '記入して', '貼り付けて', '登録して', '送金して', '振り込んで']) {
  test(`entry-op検出: ${word}`, () => assert.equal(detectPcOpAsks(`${word}ください。`)[0]?.kind, 'entry-op'));
}

test('完了形は拾わない', () => assert.equal(evaluateGroboRoute('振込9件、入れておきました。').ok, true));
test('不要・否定は拾わない', () => assert.equal(evaluateGroboRoute('不要です。入力していただかなくて大丈夫です。').ok, true));
test('AI宛ては拾わない', () => assert.equal(evaluateGroboRoute('グロボに: 振込先を入力してください。').ok, true));
test('レビュー依頼はentry-opにしない', () => assert.equal(detectPcOpAsks('入力した内容に誤字がないか確認してください。').some(a => a.kind === 'entry-op'), false));
test('能力台帳: 振込入力にbrowser-bank-transferが当たる', () => assert.ok(findLimits('振込を入力してください').some(l => l.id === 'browser-bank-transfer')));
test('exec-readiness detect: 期限付き振込にknownLimitsが付く', () => {
  const result = detect('本日中に未払い請求書9件を振り込む');
  assert.equal(result.target, true);
  assert.ok(result.knownLimits.some(l => l.id === 'browser-bank-transfer'));
});
test('checkCard: humanStepはalternativesとeffort必須', () => {
  const card = createCard({ title: '振込', kind: 'transfer', cutoffAt: '2026-12-21T18:00:00+09:00', createdAt: '2026-12-21T12:00:00+09:00' });
  for (const key of Object.keys(card.items)) card.items[key] = { ...card.items[key], status: 'done', note: '確認済み', how: key === 'reach' ? '銀行画面' : null };
  card.items.humanStep = { status: 'human', note: '承認画面で止まった', alternatives: null, effort: null };
  let result = checkCard(card, new Date('2026-12-21T13:00:00+09:00'));
  assert.ok(result.missing.includes('humanStep: 試した代替（alternatives）がありません'));
  assert.ok(result.missing.includes('humanStep: 人の作業量（effort）がありません'));
  card.items.humanStep.alternatives = ['一括ファイル'];
  card.items.humanStep.effort = { times: 1, minutes: 3, what: '承認' };
  result = checkCard(card, new Date('2026-12-21T13:00:00+09:00'));
  assert.equal(result.missing.some(m => m.includes('alternatives') || m.includes('effort')), false);
});
