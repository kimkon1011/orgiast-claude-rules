// 前田建設の振込で実測した場所を示さず依頼した事故（決まり R-1682 の7）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluatePlace, loadPlaces } from './lib/personal-auth-places.mjs';
import { evaluateGroboRoute } from './lib/grobo-route-check.mjs';

const A = '004のPC（004minpaku）のデスクトップで『前田建設24200円の振込画面を開く』をダブルクリックし、ワンタイムキーと暗証番号を入れて『振込実行』を押してください。24,200円';
const B = '【場所】PCで 楽天銀行 法人ビジネス口座 → 振込の確認画面（スマホの Chrome リモート デスクトップ → 004minpaku）\n前田建設への振込 24,200円：ワンタイムキーと暗証番号を入れて「振込実行」を押してください。';
const C = B.replace('）\n', '）（道筋の実測: 2027-01-02 12:00・004）\n');
const D = '【場所】スマホで 三井住友銀行アプリ → 振込（道筋の実測: 2027-01-02 12:00・004）\n暗証番号を入れて振込を押してください。';
const unverified = loadPlaces().map(p => ({ ...p, routeVerifiedAt: null, routeVerifiedBy: null }));
const places = unverified.map(p => p.id === 'rakuten-business-nf'
  ? { ...p, routeVerifiedAt: '2027-01-02T12:00:00+09:00', routeVerifiedBy: '004' } : p);
const codes = result => result.findings.map(f => f.code);

test('A 場所行なし', () => assert.ok(codes(evaluatePlace(A)).includes('PLACE_LINE_MISSING')));
test('B 台帳と場所行の両方に実測が必要', () => {
  for (const result of [evaluatePlace(B, { places: unverified }), evaluatePlace(C, { places: unverified }), evaluatePlace(B, { places })]) {
    assert.deepEqual(codes(result), ['PLACE_ROUTE_UNVERIFIED']);
    assert.match(result.findings[0].message, /先に実測: .*004minpaku/);
  }
});
test('C 実測済みなら5行目まで合格', () => {
  for (const text of [C, '\r\n'.repeat(4) + C.replace('2027-01-02', '1/2')]) {
    assert.deepEqual(evaluatePlace(text, { places }), { applicable: true, findings: [] });
  }
  assert.ok(codes(evaluatePlace('\n'.repeat(5) + C, { places })).includes('PLACE_LINE_MISSING'));
});
test('D 未登録の銀行', () => assert.deepEqual(codes(evaluatePlace(D)), ['PLACE_SERVICE_UNKNOWN']));
test('E 文面確認、F 完了報告、AI宛ては対象外', () => {
  for (const text of ['前田様への返信文面を確認してください。', '振込実行を押し、振込済みです。',
    '暗証番号を入れました。文面を確認してください。', 'グロボへ：パスキーの設定を確認してください。']) {
    assert.deepEqual(evaluatePlace(text), { applicable: false, findings: [] });
  }
});
test('PC操作に該当しない命令でも差し戻す', () => {
  const result = evaluateGroboRoute('金さん、楽天銀行の暗証番号を入力して。');
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('PLACE_LINE_MISSING'));
});
test('入口はAで終了値2、JSONと通常表示に場所の指摘を出す', t => {
  const file = fileURLToPath(new URL('./.place-' + process.pid + '.txt', import.meta.url));
  fs.writeFileSync(file, A, { flag: 'wx' });
  t.after(() => fs.unlinkSync(file));
  const cli = fileURLToPath(new URL('./grobo-route-check.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, '--file', file, ...args], { encoding: 'utf8' });
  const json = run('--json');
  assert.equal(json.status, 2, json.stderr);
  assert.ok(codes(JSON.parse(json.stdout)).includes('PLACE_LINE_MISSING'));
  assert.match(run().stdout, /場所: 差し戻し[\s\S]*【場所】<端末>/);
});

test('認証操作が番号付き手順に分かれた振込依頼も差し戻す', () => {
  const incident = `架空商事の振込（12,345円）は、まだ振り込まれていません（11:49に銀行の明細で確認）。先ほどの画面は時間切れです。5分ほど取れる時に、次の順でお願いします。
1. スマホの「Chrome リモート デスクトップ」で「demo-pc」を開く
2. デスクトップの「架空商事12345円の振込画面を開く」をダブルクリックし、「準備完了」が出るまで約30秒待つ（ログインと、二重払いの確認は自動です）
3. 12,345円・カクウシヨウジと出ているのを確かめ、「ワンタイムキーを送信する」を押す
4. Gmailに届いたキーと暗証番号を入れ、「振込実行」を1回だけ押す
終わったら「済み」と返してください。「準備完了」が出ない、エラーになるなどのときは、やり直さずに知らせてください。`;
  assert.ok(codes(evaluatePlace(incident)).includes('PLACE_LINE_MISSING'));
});

test('依頼と認証操作の両方がある場合に番号付き手順を検査する', () => {
  for (const step of ['1. 暗証番号を入力する。', '2) ワンタイムキーを入れる', '① 振込実行を押せ']) {
    assert.equal(evaluatePlace(step + '\n終わったら知らせてください。').applicable, true);
  }
  for (const text of ['次の順でお願いします。\n1. 画面を開く\n2) 保存を押す',
    '振込実行を押す手順の文面を確認してください', 'グロボへ：お願いします。\n① 暗証番号を入れる',
    '1. 暗証番号を入力しました。\n記録を確認してください。']) {
    assert.equal(evaluatePlace(text).applicable, false);
  }
});
