import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkPlan, detectPremiseChange, parseItemRows, parsePlanLine, watchSpec } from './lib/ship-plan-gate.mjs';

const CLI = fileURLToPath(new URL('./ship-plan-gate.mjs', import.meta.url));
const t1 = '【発送計画】状態=確定／便=1便／宛先=鹿沼ケーブルテレビ 本社／受取人=未確認／受取可能=12/15午前／その先=未確認／根拠=なし／発送予定=12/14';
const t3 = '【発送計画】状態=発送済／便=1便／宛先=早川友希様ご実家（下野市）／受取人=早川友希／受取可能=12/15 午前〜昼／その先=12/16 早川さんが会場へ持参／根拠=早川さん 12/14 18:01 KCT案件_制作グループ／発送予定=12/14／到着見込み=12/15 昼／伝票=2790-0878-4806';

test('T1 受取確認なしの確定は違反', () => {
  const result = checkPlan(parsePlanLine(t1));
  assert.equal(result.verdict, 'VIOLATION');
  assert.deepEqual(result.missing, ['受取人', 'その先', '根拠']);
});

test('T2 案は不足を残してPENDING', () => {
  const result = checkPlan(parsePlanLine(t1.replace('状態=確定', '状態=案')));
  assert.equal(result.verdict, 'PENDING');
  assert.deepEqual(result.missing, ['受取人', 'その先', '根拠']);
});

test('T3 変更後の発送済計画はOK', () => assert.equal(checkPlan(parsePlanLine(t3)).verdict, 'OK'));

test('T4 発送済の伝票空と根拠の時刻なしは違反', () => {
  assert.equal(checkPlan(parsePlanLine(t3.replace('伝票=2790-0878-4806', '伝票='))).verdict, 'VIOLATION');
  const result = checkPlan(parsePlanLine(t3.replace('根拠=早川さん 12/14 18:01 KCT案件_制作グループ', '根拠=早川さん了承')));
  assert.equal(result.verdict, 'VIOLATION');
  assert.ok(result.problems.includes('根拠に時刻が無い'));
});

test('T5 変更済は状態として認めない', () => {
  const result = checkPlan(parsePlanLine(t3.replace('状態=発送済', '状態=変更済')));
  assert.equal(result.verdict, 'VIOLATION');
  assert.ok(result.problems.includes('状態は案・確定・発送済のどれか'));
});

test('T6 17:30前に約束・添付・伝票を検出する', () => {
  const result = detectPremiseChange([
    { at: '2026-12-14T16:15:00+09:00', sender: '濱川', text: 'ヤマトと話しして18時30で約束してます' },
    { at: '2026-12-14T16:36:00+09:00', sender: '濱川', text: '出したらここに伝票貼ります', attachments: ['photo.jpg'] },
  ], { since: '2026-12-14T15:43:00+09:00' });
  assert.equal(result.changed, true);
  assert.ok(['約束', '添付（伝票写真の可能性）', '伝票'].every(reason => result.hits.some(hit => hit.reason === reason)));
});

test('T7 21:13催促前の実家・持参・添付を検出する', () => {
  const result = detectPremiseChange([
    { at: '2026-12-14T17:50:00+09:00', sender: '濱川', text: '今日出荷分はここへ送ります', attachments: ['photo.jpg'] },
    { at: '2026-12-14T18:01:00+09:00', sender: 'yuki', text: '小川様と連絡繋がらなかったので、私の実家に送ってもらい、16日に持参します' },
    { at: '2026-12-14T18:13:00+09:00', sender: '濱川', text: '明日の午前ギリかお昼から届きます', attachments: ['photo.jpg'] },
  ], { since: '2026-12-14T17:30:00+09:00' });
  assert.equal(result.changed, true);
  assert.ok(['実家', '持参', '添付（伝票写真の可能性）'].every(reason => result.hits.some(hit => hit.reason === reason)));
});

test('T8 境界以前とAI自身の発言は無視する', () => {
  const result = detectPremiseChange([
    { at: '2026-12-14T15:00:00+09:00', sender: '濱川', text: '届け先を変更します' },
    { at: '2026-12-14T18:00:00+09:00', sender: 'kimkon1011 bot', text: '伝票 2790-0878-4806' },
  ], { since: '2026-12-14T15:43:00+09:00', selfSenders: ['kimkon1011'] });
  assert.deepEqual(result, { changed: false, hits: [] });
});

test('T9 アイテム行と未タグ伝票行を抽出する', () => {
  const values = [[], [' NO\n', '注意 事項', 'アイテム名 備考', '発送時問い合わせ番号\n記入'],
    [97, t3, 'プリンター1便', '2790-0878-4806'], [99, '', '別便', '303272020446']];
  const rows = parseItemRows(values);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].no, 97);
  assert.equal(rows[0].plan.状態, '発送済');
  assert.equal(rows[1].no, 99);
  assert.equal(rows[1].untagged, true);
});

test('T10 見張り種別と計画ハッシュを作る', () => {
  const draft = watchSpec(parsePlanLine(t1.replace('状態=確定', '状態=案')), { row: 97 });
  const shipped = watchSpec(parsePlanLine(t3), { row: 97 });
  assert.equal(draft.kind, 'receipt-confirmation');
  assert.deepEqual({ kind: shipped.kind, tracking: shipped.tracking, eta: shipped.eta, confirmWith: shipped.confirmWith },
    { kind: 'arrival', tracking: '2790-0878-4806', eta: '12/15 昼', confirmWith: '早川友希' });
  assert.notEqual(draft.planHash, watchSpec(parsePlanLine(t1.replace('状態=確定', '状態=案').replace('本社', '支社'))).planHash);
});

test('T11 CLIは違反で2、前提変更で3', t => {
  const checked = spawnSync(process.execPath, [CLI, 'check', '--text', t1], { encoding: 'utf8' });
  assert.equal(checked.status, 2, checked.stderr);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-plan-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'messages.json');
  fs.writeFileSync(file, JSON.stringify([{ at: '2026-12-14T18:01:00+09:00', sender: 'yuki', text: '実家へ変更' }]));
  const premise = spawnSync(process.execPath, [CLI, 'premise', '--since', '2026-12-14T17:30:00+09:00', '--messages-file', file], { encoding: 'utf8' });
  assert.equal(premise.status, 3, premise.stderr);
  assert.match(premise.stdout, /PREMISE_CHANGED/);
});

test('T12 説明つきの未確認は空として扱う', () => {
  const line = '【発送計画】状態=発送済／便=トレカ本体／宛先=鹿沼ケーブルテレビ 本社（小川直久様）／受取人=小川直久様（本社）／受取可能=12/15（本社の営業時間内）／その先=未確認（本社から会場へ、誰がいつ運ぶか）／根拠=小川様 12/13 18:36「鹿沼市の本社で大丈夫です」（summary-008）／発送予定=12/14／到着見込み=12/15／伝票=ヤマト 303272020446';
  const result = checkPlan(parsePlanLine(line));
  assert.equal(result.verdict, 'VIOLATION');
  assert.deepEqual(result.missing, ['その先']);

  assert.equal(checkPlan(parsePlanLine(line.replace('その先=未確認（本社から会場へ、誰がいつ運ぶか）', 'その先=12/16 小川様が車で会場へ'))).verdict, 'OK');
  assert.equal(checkPlan(parsePlanLine(line.replace('その先=未確認（本社から会場へ、誰がいつ運ぶか）', 'その先=不要（届け先＝会場）'))).verdict, 'OK');

  const pending = checkPlan(parsePlanLine(line.replace('状態=発送済', '状態=案').replace('受取人=小川直久様（本社）', '受取人=未確認')));
  assert.equal(pending.verdict, 'PENDING');
  assert.ok(pending.missing.includes('受取人'));
});

test('T13 積込み済の行を除外し伝票番号の未タグ行だけ返す', () => {
  const values = [[], ['NO', '注意事項', 'アイテム名', '発送時問い合わせ番号'],
    [101, '', '倉庫積込み', '積込み済(JIT 便)'],
    [102, '', 'ヤマト便', '2790-0878-4806'],
    [103, '', '別便', '303272020446']];
  const rows = parseItemRows(values);
  assert.deepEqual(rows.map(row => ({ no: row.no, tracking: row.tracking, untagged: row.untagged })), [
    { no: 102, tracking: '2790-0878-4806', untagged: true },
    { no: 103, tracking: '303272020446', untagged: true },
  ]);
});

test('T14 CLI表出力はアイテム名の改行と連続空白をまとめる', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-plan-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'values.json');
  fs.writeFileSync(file, JSON.stringify([[], ['NO', '注意事項', 'アイテム名', '発送時問い合わせ番号'],
    [104, '', '折りたたみ\n  テーブル', '303272020446']]));
  const checked = spawnSync(process.execPath, [CLI, 'check', '--values-file', file], { encoding: 'utf8' });
  assert.equal(checked.status, 0, checked.stderr);
  assert.match(checked.stdout, /3 \| 104 \| 折りたたみ テーブル \| 警告: 発送計画なし \|/);
  assert.doesNotMatch(checked.stdout, /折りたたみ\r?\n/);
});
