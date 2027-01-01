import './test-fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText, extractShownBlocks, classifyKimReply, findApproval, isExternalChat } from './lib/send-approval.mjs';

test('宛先の指定・差し替えは承認にならない', () => {
  for (const text of ['過去の担当者に送って', 'やっぱり別の人に送って', '前の担当の方に送って', '木下さんに送って',
    '〇〇様宛てで送って', '担当者個人に送って', '共通窓口じゃなくて木下さんに', '宛先を変えて送って', 'a@example.jpへおくって']) {
    assert.deepEqual(classifyKimReply(text), { kind: 'EDIT_REQUEST', reason: '宛先の変更指示' }, text);
  }
  for (const text of ['送ってよい', '送って', 'おくって', 'それで送って', 'これで送って', '送ってください',
    'その文面で送って', '明日9時に送って', 'すぐに送って', 'この文案でMessengerグループへ送って']) {
    assert.equal(classifyKimReply(text).kind, 'APPROVE', text);
  }
});
import { bodyB, message, at, kim, fuwa, config, approvals, granted, shown } from './test-fixtures/send-approval/incident.mjs';

const find = (messages = granted(), extra = {}) => findApproval({ chatID: 'B', chatTitle: '受信者Bさん', channel: 'Facebook', body: bodyB,
  approvalMessages: messages, now: at('14:52:00'), ...config, ...extra });

test('HTMLのタグと実体参照を復元、文面は空行と改行以外を維持する', () => {
  assert.equal(htmlToText('<div>&amp;&lt;&gt;&quot;&#39;&nbsp;<br>x</div><p>y</p><ul><li>z</li></ul>'), '&<>"\' \nx\ny\nz\n');
  assert.deepEqual(extractShownBlocks(shown('\r\n  a  \r\nb\r\n\r\n') + '\n' + shown('other', '受信者A')), [
    { recipient: '受信者B', channel: 'Messenger', body: '  a  \nb' }, { recipient: '受信者A', channel: 'Messenger', body: 'other' },
  ]);
});

for (const [text, direct, kind] of [
  ['bくんは受信者Bさん', false, 'IDENTITY_ONLY'], ['15日9時で合ってる？', false, 'QUESTION'],
  ['9:00-10:00 東京駅', false, 'DATETIME_ONLY'], ['訂正は送らなくてよい', false, 'REJECT'], ['ここ直して', false, 'EDIT_REQUEST'],
  ['OK', true, 'APPROVE'], ['OK', false, 'OTHER'], ['OK！👍', true, 'APPROVE'],
  ['bくんは受信者Bさん。これで送って', false, 'APPROVE'], ['送って。でも待って', true, 'REJECT'],
  ['送って。ここ修正', true, 'EDIT_REQUEST'], ['OK?', true, 'QUESTION'], ['3通とも送って', false, 'APPROVE'],
]) test(`返事分類: ${text} => ${kind}`, () => assert.equal(classifyKimReply(text, { directlyAfterShow: direct }).kind, kind));

for (const text of [
  '…ちゃんとBeeper経由でふわに訂正文面案と理由を送るなど。そこまでやらせれば、それを金功勇に確認してOKならおくれるよね。…',
  '資料を送るなどして対応して', '今日中に送らなきゃ', '早く送らないと',
  '送らなければ', '送らなくては', '送らなくちゃ',
]) test(`例示・必要性を取消と誤判定しない: ${text}`, () => assert.notEqual(classifyKimReply(text).kind, 'REJECT'));

for (const text of ['送るな', 'まだ送るなよ', '送らないで', '送らなくていい']) {
  test(`送信の禁止・辞退: ${text}`, () => assert.equal(classifyKimReply(text).kind, 'REJECT'));
}

test('事故41: 全文なしでも本人特定の返事を理由に残す', () => {
  const result = find(approvals);
  assert.equal(result.code, 'NO_SHOWN_BODY');
  assert.ok(result.reasons.includes('金さんの返事 14:51 は本人特定（IDENTITY_ONLY）'));
});
test('本人特定・日時だけでは承認しない、反応は承認ではない', () => {
  assert.equal(find(granted('bくんは受信者Bさん')).code, 'IDENTITY_ONLY');
  assert.equal(find(granted('9:00 東京駅')).code, 'DATETIME_ONLY');
  assert.equal(find(granted().map(m => m.senderID === kim ? { ...m, type: 'REACTION' } : m)).code, 'NOT_APPROVED');
});
test('明示承認・並び替え・1文字差分・空白差分・有効期限・消費済み', () => {
  const result = find(granted().reverse());
  assert.equal(result.code, 'OK');
  assert.equal(result.approvalId, 'show-B:reply-B:受信者B');
  assert.equal(find(granted(), { consumed: new Set([result.approvalId]) }).code, 'ALREADY_CONSUMED');
  assert.equal(find(granted(), { now: '2026-12-16T14:51:13Z' }).code, 'EXPIRED');
  const mismatch = find(granted(), { body: bodyB.replace('（月）', '（火）') });
  assert.equal(mismatch.code, 'BODY_MISMATCH'); assert.match(mismatch.reasons.at(-1), /1行目・\d+文字目.*（月）.*（火）/);
  assert.equal(find(granted(), { body: bodyB + ' ' }).code, 'BODY_MISMATCH');
  assert.equal(find(granted(), { body: '\r\n' + bodyB + '\r\n' }).code, 'OK');
});
test('ふわの別メッセージを挟んだOKは無効、別承認チャットの返事も無効', () => {
  const m = granted('OK'); m.splice(1, 0, message('interrupt', '14:50:30', fuwa, '別の話'));
  assert.equal(find(m).code, 'NOT_APPROVED');
  assert.equal(find(granted('OK')).code, 'OK');
  assert.equal(find(granted().map(m => m.senderID === kim ? { ...m, chatID: 'other' } : m)).code, 'NOT_APPROVED');
});
test('最初の決定的な返事・再提示・未来・偽の名前・経路を照合する', () => {
  assert.equal(find([...granted('待って'), message('later', '14:51:30', kim, '送って')]).code, 'REJECTED');
  assert.equal(find(granted('直して')).code, 'EDIT_REQUESTED');
  assert.equal(find([...granted(), message('new-show', '14:51:30', fuwa, shown())]).code, 'NOT_APPROVED');
  assert.equal(find(granted(), { now: at('14:50:30') }).code, 'NOT_APPROVED');
  assert.equal(find(granted().map(m => m.senderID === kim ? { ...m, senderID: '@imposter', senderName: '金さん' } : m)).code, 'NOT_APPROVED');
  assert.equal(find(granted(), { channel: 'LINE' }).code, 'CHANNEL_MISMATCH');
});
test('Museと登録chatだけ社内、未知は社外', () => {
  const options = { isInternal: id => id === 'internal' };
  assert.equal(isExternalChat({ accountID: 'muse.1' }, options), false);
  assert.equal(isExternalChat({ chatID: 'internal' }, options), false);
  assert.equal(isExternalChat({ network: 'Muse' }, options), true);
  assert.equal(isExternalChat({}, options), true);
});
test('複数宛先のブロックを1つの返事で承認しても承認IDと消費は宛先別', () => {
  const messages = granted('全部送って');
  messages[0].text += '\n' + shown('Aの本文', '受信者A');
  const b = find(messages);
  const a = find(messages, { chatTitle: '受信者A様', body: 'Aの本文', consumed: [b.approvalId] });
  assert.equal(b.ok, true); assert.equal(a.ok, true); assert.notEqual(a.approvalId, b.approvalId);
});
test('別の宛先への提示は元の宛先の承認を失効させない', () => {
  const messages = [...granted(), message('other-show', '14:51:30', fuwa, shown('Aの本文', '受信者A'))];
  assert.equal(find(messages).ok, true);
});
test('宛先の敬称と空白のみを正規化、未承認とNGは承認にしない', () => {
  assert.equal(find(granted(), { chatTitle: '受 信 者 B ちゃん' }).ok, true);
  assert.equal(classifyKimReply('まだ未承認').kind, 'REJECT');
  assert.equal(classifyKimReply('これNGです').kind, 'REJECT');
});
test('type無しのふわの提示（HTML付き）＋金さんの明示承認でOK', () => {
  const noTypeShow = { ...message('no-type-show', '14:50:00', fuwa, shown()), type: undefined };
  assert.equal(find([noTypeShow, message('reply', '14:51:12', kim, 'これで送って')]).code, 'OK');
});
test('type無しのふわの提示（&lt;p&gt;タグが外側にある）＋金さんの承認でOK', () => {
  const htmlShown = `<p>【送信文面】宛先: 受信者B / 経路: Messenger\n${bodyB}\n【ここまで】</p>`;
  const noTypeShow = { ...message('html-p-show', '14:50:00', fuwa, htmlShown), type: undefined };
  assert.equal(find([noTypeShow, message('html-p-reply', '14:51:12', kim, 'これで送って')]).code, 'OK');
});
test('type無しのふわの提示（&lt;strong&gt;タグが外側にある）＋金さんの承認でOK', () => {
  const htmlShown = `<strong>【送信文面】宛先: 受信者B / 経路: Messenger\n${bodyB}\n【ここまで】</strong>`;
  const noTypeShow = { ...message('html-strong-show', '14:50:00', fuwa, htmlShown), type: undefined };
  assert.equal(find([noTypeShow, message('html-strong-reply', '14:51:12', kim, 'これで送って')]).code, 'OK');
});
test('type REACTIONの金さんの返事は承認にならない', () => {
  const reaction = { ...message('reaction', '14:51:12', kim, ''), type: 'REACTION' };
  assert.equal(find([message('show', '14:50:00', fuwa, shown()), reaction]).code, 'NOT_APPROVED');
});

test('提示側・送信側の注記行だけを照合から除く', () => {
  const annotated = bodyB + '\n\n※本返信はAIが作成しています。';
  const messages = granted();
  messages[0].text = shown(annotated);
  assert.equal(find(messages).ok, true);
  assert.equal(find(granted(), { body: annotated }).ok, true);
  assert.equal(find(messages, { body: bodyB + '。' }).code, 'BODY_MISMATCH');
});
