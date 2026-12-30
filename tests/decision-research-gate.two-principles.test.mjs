import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, judgeTwoPrinciples, formatReason } from '../tools/decision-research-gate.mjs';

const request = 'PR #3285 をマージしてよいか、はい・いいえで返してください。推奨ははいです。';
const line = '長期：バックアップ失敗に気づける／手間：金さんの操作1回';
const missing = '2原則の照合行（例「長期：○○／手間：金さんの操作○回」）。RULES-MASTER「すべての提案と金さんへの連絡は2原則に照らしてから出す」3.';
const pass = { triggered: false, missing: [] };

test('判断依頼に照合行がなければ RESEARCH-OK でも差し戻す', () => {
  for (const text of [request, request + '\n[RESEARCH-OK]']) {
    assert.deepEqual(judge(text), { triggered: true, missing: [missing] });
  }
  assert.match(formatReason([missing]), /長期：○○／手間/);
});

test('同じ行に長期と手間があれば区切り・順序を問わない', () => {
  for (const example of [line, '2原則：長期＝データ消失の危険を止める／手間＝金さんの操作1回', '手間:0、長期=安定']) {
    assert.deepEqual(judge(request + '\n' + example), pass);
  }
});

test('依頼なし・否定・完了・引用・コードだけなら発火しない', () => {
  for (const text of ['次に kim がすること：なし', '次に kim がすること：なし（承認待ち）', 'なし（返してくださいと案内）',
    '推奨は不要', '判断済みの推奨案', '> 推奨ははいです。返してください。', '「推奨」『承認待ち』', '~~~\n推奨\n~~~',
    '次に kim がすること：確認\n返してください']) assert.deepEqual(judge(text), pass, text);
});

test('各依頼表現は単独でも発火し、別行の否定に影響されない', () => {
  for (const text of ['はい・いいえ', 'はい／いいえ', '推奨', '判断してほしい', '決めてほしい', '承認を', '承認して', '承認待ち', '承認が必要',
    ...['してください', 'お願い', '返して', '決めて', '選んで'].map(word => '次に kim がすること：' + word)]) {
    assert.deepEqual(judgeTwoPrinciples('判断済み\n' + text), [missing], text);
  }
});

test('別行、空欄、引用、コードは照合行に数えない', () => {
  for (const example of ['長期：安定\n手間：0', '長期： ／手間：0', '手間：、長期：安定', '長期：安定／手間： ', '> ' + line, '「' + line + '」', '~~~\n' + line + '\n~~~']) {
    assert.deepEqual(judgeTwoPrinciples(request + '\n' + example), [missing], example);
  }
});

test('免除理由は前後の空白を除いて20文字以上必要で、引用は無効', () => {
  const marker = '[TWO-PRINCIPLES-OK: 社外送信の承認カードで2原則は本文に記載済み]';
  assert.deepEqual(judge(request + '\n' + marker), pass);
  assert.deepEqual(judgeTwoPrinciples(request + '[TWO-PRINCIPLES-OK: ' + 'あ'.repeat(20) + ']'), []);
  assert.deepEqual(judgeTwoPrinciples(request + '[TWO-PRINCIPLES-OK: ' + 'あ'.repeat(19) + ' ]'), [missing]);
  assert.deepEqual(judgeTwoPrinciples(request + '\n> ' + marker), [missing]);
});

test('照合の免除は無料経路と比較表の不足を免除しない', () => {
  const paid = '有料プランを推奨します。購入してください。';
  const result = judge(paid + '\n[TWO-PRINCIPLES-OK: ' + 'あ'.repeat(20) + ']');
  assert.ok(result.missing.some(item => item.includes('FREE-ALT-CHECKED')));
  assert.ok(result.missing.some(item => item.includes('比較表')));
  assert.deepEqual(judge(paid).missing.filter(item => item !== missing), result.missing);
  assert.ok(!result.missing.includes(missing));
  assert.deepEqual(judge(paid + '[TWO-PRINCIPLES-OK: 比較不要と判断済みの承認カードに照合行を記載済み]'), result);
});
