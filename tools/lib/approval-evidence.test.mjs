import test from 'node:test';
import assert from 'node:assert/strict';
import { approved, approvedAfter, readEvidence, shellSegments } from './approval-evidence.mjs';
test('explicit consent rejects negation, questions and incidental substrings', () => {
  for (const s of ['送らないで', '送信してはいけません', 'OKではない', 'OK?', 'book', 'はい、まだ待って', '送ってよいか確認して']) assert.equal(approved(s, 'mail'), false, s);
  for (const s of ['OK', 'はい', '送ってよいです。', '送信して']) assert.equal(approved(s, 'mail'), true, s);
});
test('sidechains, other sessions, tool results and later revocation cannot consent', () => {
  const a = {type:'assistant',content:'body'};
  const rows = readEvidence({session_id:'one', transcript:[a,{type:'user',content:'OK',isSidechain:true},{type:'user',content:'OK',sessionId:'two'}]});
  assert.equal(approvedAfter(rows, s => s === 'body', 'mail'), false);
  assert.equal(approvedAfter([a,{type:'user',content:[{type:'tool_result',content:'OK'}]}], () => true, 'mail'), false);
  assert.equal(approvedAfter([a,{type:'user',content:'OK'},{type:'user',content:'待って'}], () => true, 'mail'), false);
});
test('shell tokenizer preserves quoted Windows paths and separates compound commands', () => {
  assert.deepEqual(shellSegments('node "C:\\some dir\\tool.mjs" --body "a b"; rm x'), [['node','C:\\some dir\\tool.mjs','--body','a b'],['rm','x']]);
});

const consentCases = [
  ['OK', true, ['mail', 'delete']],
  ['OKです', true, ['mail', 'delete']],
  ['OK です', true, ['mail', 'delete']],
  ['全て OK です', true, ['mail', 'delete']],
  ['確認事項の1から3番は全て OK です', true, ['mail', 'delete']],
  ['はい、送ってください', true, ['mail']],
  ['送ってよい', true, ['mail']],
  ['送って大丈夫です', true, ['mail']],
  ['確認しました。送ってよいです', true, ['mail']],
  ['確認しました。送ってよい', true, ['mail']],
  ['問題ないので送って', true, ['mail']],
  ['消してOK', true, ['delete']],
  ['削除してよいです', true, ['delete']],
  ['送ってよいですか？', false, ['mail', 'delete']],
  ['まだ送らないで', false, ['mail', 'delete']],
  ['待って', false, ['mail', 'delete']],
  ['やめて', false, ['mail', 'delete']],
  ['NG', false, ['mail', 'delete']],
  ['OK? ', false, ['mail', 'delete']],
  ['OK、送らないで', false, ['mail']],
  ['OK、送信しないで', false, ['mail']],
  ['OK、消さないで', false, ['delete']],
  ['OK、削除しないで', false, ['delete']],
  ['OK、まだ送らない', false, ['mail']],
  ['OK、取り消し', false, ['mail', 'delete']],
  ['ダメ、送って', false, ['mail']],
  ['駄目、削除して', false, ['delete']],
  ['不可、送って', false, ['mail']],
  ['NG、削除して', false, ['delete']],
  ['送ってよいか', false, ['mail']],
  ['削除していいか', false, ['delete']],
];
for (const [text, expected, kinds] of consentCases) {
  for (const kind of kinds) {
    test(`approval (${kind}): ${JSON.stringify(text)} => ${expected}`, () => {
      assert.equal(approved(text, kind), expected);
    });
  }
}

const mailForms = ['おくって', 'おくってよい', 'おくっていい', 'おくってください', '送っといて', 'おくっといて', '送信して'];
test('本人特定・日時・質問・拒否・編集依頼をメール送信の承認にしない', () => {
  for (const text of ['bくんは受信者Bさん', '9:00-10:00 東京駅', '15日9時で合ってる？', '訂正は送らなくてよい', 'OK、ここ直して']) {
    assert.equal(approved(text, 'mail'), false, text);
    assert.equal(approvedAfter([{ type: 'assistant', content: '全文' }, { type: 'user', content: text }], () => true, 'mail'), false);
  }
});
for (const text of mailForms) {
  test(`mail consent accepts ${text}`, () => assert.equal(approved(text, 'mail'), true));
}
const reaffirmations = ['送ってといったのに、送られない理由はなに？', '送ってって言ったよね？', 'おくってと言ったのに送られてない', '送ってと言っている。', '送信してと言っているのに？', 'おくってっていってるのに？'];
for (const text of reaffirmations) {
  test(`mail reaffirmation accepts ${text}`, () => {
    assert.equal(approved(text, 'mail'), true);
    assert.equal(approved(text, 'delete'), false);
  });
}
for (const text of ['おくらないで', 'まだおくらない', 'OK、おくらないで', 'OK、まだおくらない', '送ってといったけど、やっぱり待って', '送っていいですか？', 'おくっていいですか？', '送ってと言ったらどうなる？', '送ってと言ったっけ？']) {
  test(`mail consent rejects ${text}`, () => assert.equal(approved(text, 'mail'), false));
}
for (const text of ['送らないで', 'おくらないで', 'まだおくらない', '待って', 'やめて', 'ダメ', 'NG']) {
  test(`revocation overrides reaffirmation: ${text}`, () => {
    assert.equal(approved(`送ってって言ったよね？ でも${text}？`, 'mail'), false);
  });
}
