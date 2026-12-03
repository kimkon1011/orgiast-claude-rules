import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFirstSentenceAnswer, openQuestions, workaroundCloseGuard } from './lib/first-sentence-answer.mjs';

const q = '①会社のGoogleアカウントに入れない';
const Q = (text, at, chatID = '1116', senderName = 'なっちゃん') => ({ chatID, senderName, isSender: false, text, at });
const S = (text, at, chatID = '1116') => ({ chatID, senderName: 'me', isSender: true, text, at });
const codes = (draft, messages, opts = {}) => checkFirstSentenceAnswer({ draft, messages, ...opts }).findings.map(f => f.code);

const T1 = [{ chatID: '1116', senderName: 'なっちゃん', isSender: false, text: '', attachments: [{}], at: '2026-11-29T20:08:01Z' }, Q(q, '2026-11-29T20:15:13Z'), Q(q, '2026-11-29T20:15:33Z')];
const one = [Q(q, '2026-11-29T20:15:13Z')];

test('T1 今回のケース: 別件で始まる返信は止め、①に答える返信は通す', () => {
  const bad = codes('（AIが代理で返信しています）\nなっちゃん、おつかれさまです。今朝は社会保険の投函があるうえに、もう1件お願いが重なってしまい、ごめんなさい。', T1);
  assert.ok(bad.includes('FIRST_SENTENCE_NOT_ANSWER'));
  assert.ok(bad.includes('REPEAT_NOT_FIRST'));
  assert.deepEqual(codes('（AIが代理で返信しています）なっちゃん、会社のGoogleアカウントは直さなくて大丈夫です。送付書はログイン不要のPDFでこのLINEに送ります。', T1), []);
});
test('T2 すぐ答えられない: 調べ中＋こちらから連絡は通し、調べ中だけは止める', () => {
  assert.deepEqual(codes('今調べています。わかったらこちらから連絡します。', one), []);
  assert.ok(codes('今調べています。', one).includes('INTERIM_NO_PROMISE'));
});
test('T3 同じ質問が2回（間に別件の返信）: 答え漏れとして扱う', () => {
  const m = [Q(q, '2026-11-29T20:15:13Z'), S('社保の写真ありがとうございます。', '2026-11-29T20:16:00Z'), Q(q, '2026-11-29T20:17:00Z')];
  assert.equal(openQuestions(m).repeats.length, 1);
  assert.ok(codes('社保の件は確認しました。', m).includes('REPEAT_NOT_FIRST'));
  assert.deepEqual(codes('Googleアカウントの件、送付書はPDFで送るのでログイン不要です。', m), []);
});
test('T4 台帳: 回避策だけでは困りごとの行を閉じない', () => {
  const row = { task: 'なっちゃん 会社のGoogleアカウントに入れない', doneWhen: 'アカウントに入れることを確認（解消）' };
  assert.ok(workaroundCloseGuard(row, 'ほなみさんに印刷を頼みました'));
  assert.equal(workaroundCloseGuard(row, 'なっちゃんが会社アカウントにログインできました'), '');
  assert.equal(workaroundCloseGuard({ task: '資格証明書を発送', doneWhen: '追跡番号' }, 'ほなみさんに頼みました'), '');
});
test('T5 長いお礼で埋もれる返信は止める', () => {
  assert.ok(codes('写真9枚ありがとうございます。確認しました。会社のGoogleアカウントは直さなくて大丈夫です。', one).includes('FIRST_SENTENCE_NOT_ANSWER'));
});
test('T6 番号つきの一部だけ答える返信は止める', () => {
  const m = [Q('①送付書が開けない\n②法務局は何時までですか？', '2026-11-29T20:15:13Z')];
  assert.ok(codes('送付書はPDFで送るので開けなくて大丈夫です。', m).includes('QUESTION_DROPPED'));
  assert.deepEqual(codes('送付書はPDFで送るので開けなくて大丈夫です。法務局の窓口は17時までです。', m), []);
});
test('T7 定型文だけの返信は止める', () => {
  assert.ok(codes('Googleアカウントの件、承知しました。', one).includes('FIRST_SENTENCE_ACK_ONLY'));
});
test('T8 複数の質問の2つ目が落ちる返信は止める', () => {
  const m = [Q('送付書が開けない', '2026-11-29T20:15:13Z'), Q('レターパックはどこで買えますか？', '2026-11-29T20:15:20Z')];
  assert.ok(codes('送付書はPDFで送ります。', m).includes('QUESTION_DROPPED'));
});
test('T9 答えたのに再質問: 答え漏れとして最初の一文で答える', () => {
  const m = [Q(q, '2026-11-29T20:15:13Z'), S('Googleアカウントは今調べています。わかったらこちらから連絡します。', '2026-11-29T20:16:00Z'), Q(q, '2026-11-29T21:00:00Z')];
  assert.ok(codes('社保の写真は大丈夫です。', m).length > 0);
  assert.deepEqual(codes('Googleアカウントは直さずに済むよう、送付書をPDFで送ります。', m), []);
});
test('T10 チャットをまたいだ同じ質問も答え漏れ', () => {
  const m = [Q(q, '2026-11-29T20:15:13Z'), Q(q, '2026-11-29T20:30:00Z', '1221'), S('社保の件ありがとう', '2026-11-29T20:40:00Z')];
  assert.equal(openQuestions(m).repeats.length, 1);
  assert.ok(codes('法務局は17時までです。', m).includes('REPEAT_NOT_FIRST'));
});
test('T13 別チャットの別人の質問は数えない（targetChatID）', () => {
  const m = [Q(q, '2026-11-29T20:15:13Z'), Q('キャンセルしてくれる？', '2026-11-29T20:10:00Z', '900', 'ゆりえ')];
  assert.deepEqual(codes('なっちゃん、会社のGoogleアカウントは直さなくて大丈夫です。', m, { targetChatID: '1116' }), []);
  assert.ok(codes('なっちゃん、会社のGoogleアカウントは直さなくて大丈夫です。', m).includes('QUESTION_DROPPED'));
});
test('T14 同じ人でも別チャットの私的な質問は数えない（再送だけ拾う・2026-11-30 実データの誤検知）', () => {
  const m = [Q(q, '2026-11-29T20:15:13Z'), Q('家族だけで食べに行く？笑', '2026-11-30T01:25:24Z', '777')];
  assert.deepEqual(codes('なっちゃん、会社のGoogleアカウントは直さなくて大丈夫です。', m, { targetChatID: '1116' }), []);
  const r = [Q(q, '2026-11-29T20:15:13Z'), Q(q, '2026-11-29T20:30:00Z', '1221')];
  assert.ok(codes('法務局は17時までです。', r, { targetChatID: '1116' }).includes('REPEAT_NOT_FIRST'));
});