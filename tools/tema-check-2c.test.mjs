import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTema } from './lib/tema-check.mjs';

const record = '\n[TEMA-CHECK]\n候補: 電子提出 / 紙\n[/TEMA-CHECK]';
const codes = text => checkTema(text).findings.map(f => f.code);
test('依頼フォームと押印予定を伝える報告は記録不要', () => {
  const result = checkTema('A さん、ご連絡ありがとうございます。依頼フォームの 12 行目に書き足しました。押印は 12/25 の 11:00 ごろです。リンクを開くだけで見られます（ログインは要りません）。');
  assert.equal(result.applies,false);
  assert.equal(result.ok,true);
});
for (const text of ['押印をお願いします。','共有フォルダにログインしてください。','先ほどの依頼は取り消します','明日までに依頼書を送って','依頼書を取ってきて。']) {
  test(text + ' は記録が必要', () => assert.ok(codes(text).includes('TEMA_NO_RECORD')));
}
for (const text of ['署名してくれますか','パスワードを教えて','明日、窓口へ来所のこと。','押印できますか？','一緒に窓口へ行きましょう','郵送してほしいです','押印してもらえると助かります','押印を頼む。','押印のうえご返送願います','押印を依頼します','書類は法務局の窓口へ。']) {
  test(text + ' は頼む形・質問として記録が必要', () => assert.ok(codes(text).includes('TEMA_NO_RECORD')));
}
test('伝聞・理由・お礼・URL の記号・済んだことの報告は頼む形にしない', () => {
  for (const text of ['先方は明日来所するとのことです。','押印は 11 時ですから間に合います。','押印はこちらで対応しますから大丈夫です。','ご対応くださいましてありがとうございます。','押印の手順は https://example.com/page?tab=1 にまとめました。','押印は先方に書いてもらえました。','押印のスケジュールを\nお送りしました。'])
    assert.equal(checkTema(text).applies,false,text);
});
test('旧判定で対象外の文末表現だけでは新しく止めない', () => {
  assert.equal(checkTema('明日までに書類を送って').applies,false);
});
test('検証記録があれば紙の理由を検査', () => {
  for (const text of ['書類は窓口へ持参してください。','押印の予定です。'])
    assert.ok(codes(text+record).includes('TEMA_PAPER_NO_REASON'));
});
test('否定だけの文はサインイン検査から外す', () => {
  for (const word of ['なしで','要りません','いりません','必要はありません','必要ありません','しなくてよい','しなくていい','しなくて大丈夫','しなくて構いません','しなくてかまいません']) {
    assert.ok(!codes('ログインは'+word+'。リンクを開いて印刷してください。'+record).some(c => c.startsWith('SIGNIN_')),word);
  }
});
test('否定と依頼が同じ文ならサインイン検査を維持', () => {
  assert.ok(codes('ログインは要りませんが、古い保存パスワードでログインしてください。'+record).some(c => c.startsWith('SIGNIN_')));
});
test('自分の行動の報告と名詞だけでは依頼にしない', () => {
  for (const text of ['ログインして確かめました。','郵送しておきます。','窓口へ持参しました。','ご対応ありがとうございます。'])
    assert.equal(checkTema(text).applies,false,text);
});
