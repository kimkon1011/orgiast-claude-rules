import test from 'node:test';
import assert from 'node:assert/strict';
import { auditScheduleDeferrals, findScheduleDeferral } from './schedule-deferral.mjs';

test('予定と欄の先延ばしを検出する', () => {
  for (const phrase of ['帰国後', 'あとで', '次回', '後日', '落ち着いたら', '時間があれば', '次の確認日に', '期限に間に合うのであとで']) {
    assert.equal(findScheduleDeferral(`${phrase}に確認します`), phrase);
    assert.equal(findScheduleDeferral(phrase, { field: true }), phrase);
  }
});

test('引用や過去の事実を除外し、同じ報告の今後の予定を検出する', () => {
  assert.equal(findScheduleDeferral('> 帰国後に確認します\n「次回確認します」との引用。後日確認した。'), null);
  assert.equal(findScheduleDeferral('後日確認した。時間があれば登録します。'), '時間があれば');
  assert.equal(findScheduleDeferral('金さんの承認待ち。承認直前まで完了済み。金さんの承認後に送信します。'), null);
  assert.equal(findScheduleDeferral('金さんの承認待ち。承認直前まで完了済み。帰国後に確認します。'), '帰国後');
});

test('未完行の対象欄と依頼IDだけを返す', () => {
  assert.deepEqual(auditScheduleDeferrals([
    { id: 'active', nextCheckAt: '次回', resumeCondition: '帰国後に再開', statusReason: '落ち着いたら対応', note: '後日対応' },
    { id: 'done', status: '完了', statusReason: '後日対応' },
  ]), [
    { id: 'active', field: '次回確認', phrase: '次回' },
    { id: 'active', field: '状態理由', phrase: '落ち着いたら' },
    { id: 'active', field: '再開条件', phrase: '帰国後' },
  ]);
});
