import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFirstSentenceAnswer, workaroundCloseGuard } from './lib/first-sentence-answer.mjs';
import * as lib from './lib/first-sentence-answer.mjs';

const codes = draft => checkFirstSentenceAnswer({ draft }).findings.map(f => f.code);

test('2026-12-05 未回答の質問の列挙は廃止（QUESTION_DROPPED・REPEAT_NOT_FIRST・FIRST_SENTENCE_NOT_ANSWER・ACK_ONLY は出ない）', () => {
  assert.equal(lib.openQuestions, undefined);
  const messages = [{ chatID: '531', senderName: 'x', isSender: false, text: 'こちらいかがでしょうか', at: '2026-12-04T07:49:02Z' }];
  for (const d of ['佐藤さん、お疲れさまです。別件のご連絡です。', 'Googleアカウントの件、承知しました。']) {
    const r = checkFirstSentenceAnswer({ draft: d, messages, targetChatID: '531' });
    assert.deepEqual(r.findings, []);
    assert.equal(r.ok, true);
  }
});
test('質問と無関係な INTERIM_NO_PROMISE は残す', () => {
  assert.deepEqual(codes('今調べています。わかったらこちらから連絡します。'), []);
  assert.ok(codes('今調べています。').includes('INTERIM_NO_PROMISE'));
});
test('2026-12-05 中身のない受領返事は EMPTY_ACK_REPLY で止める', () => {
  for (const d of [
    '河原木さん、お疲れさまです。確認して、今日中に返します。',
    '確認して返します。',
    '承知しました。後ほど連絡します。',
    'お疲れさまです。確認の上、ご連絡いたします。',
  ]) assert.ok(codes(d).includes('EMPTY_ACK_REPLY'), d);
});
test('答え・結果のある文面は EMPTY_ACK_REPLY で止めない', () => {
  for (const d of [
    'キャンセルしなくて大丈夫です。',
    '河原木さん、お疲れさまです。3862は廃棄でお願いします。',
    'クリーナーの購入は済みました。念のため明日確認して連絡します。',
    'ありがとうございます。',
  ]) assert.ok(!codes(d).includes('EMPTY_ACK_REPLY'), d);
});
test('台帳: 回避策だけでは困りごとの行を閉じない', () => {
  const row = { task: 'なっちゃん 会社のGoogleアカウントに入れない', doneWhen: 'アカウントに入れることを確認（解消）' };
  assert.ok(workaroundCloseGuard(row, 'ほなみさんに印刷を頼みました'));
  assert.equal(workaroundCloseGuard(row, 'なっちゃんが会社アカウントにログインできました'), '');
  assert.equal(workaroundCloseGuard({ task: '資格証明書を発送', doneWhen: '追跡番号' }, 'ほなみさんに頼みました'), '');
});
