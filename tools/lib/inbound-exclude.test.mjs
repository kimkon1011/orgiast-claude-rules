import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyExclusion, isSelfSent } from './inbound-exclude.mjs';

const config = JSON.parse(fs.readFileSync(new URL('../../config/inbound-router.json', import.meta.url), 'utf8'));

test('自社アドレス・自社表示名・isSenderを除外し、社内向け・似たアドレスは渡す', () => {
  const ctx = { config: { ...config, selfBeeperNames: ['自社アカウント'] } };
  // Self mailboxes and beeper indicators are always self-sent
  for (const item of [
    { kind: 'beeper', senderName: '自社アカウント' },
    { kind: 'beeper', isSender: true },
    { sender: 'seisaku-team@orgiast.jp' },
  ]) assert.equal(classifyExclusion(item, ctx).category, 'self-sent');
  // Internal sender with external recipient → self-sent (outbound copy)
  assert.equal(classifyExclusion({ sender: 'sales@orgiast.jp', to: 'client@example.com' }, ctx).category, 'self-sent');
  // Internal sender with only internal recipients → deliver
  assert.equal(classifyExclusion({ sender: 'sales@orgiast.jp', to: 'shirakawa.e@orgiast.jp' }, ctx).exclude, false);
  assert.equal(classifyExclusion({ sender: 'sales@orgiast.jp', to: '' }, ctx).exclude, false);
  assert.equal(classifyExclusion({ sender: '社内 <sales@orgiast.jp>' }, ctx).exclude, false);
  // Non-matching domain
  assert.equal(classifyExclusion({ sender: 'sales@orgiast.jp.example' }, ctx).exclude, false);
  // Error acknowledgment exception still applies
  assert.equal(classifyExclusion({
    sender: 'sales@orgiast.jp', to: 'client@example.com',
    title: '見積の送付', text: '提出済みの内容に誤りがございました。',
  }, ctx).exclude, false);
});

test('確認済みの後続返信と通知だけを除外する', () => {
  const item = { sender: 'client@example.com', text: '見積書をお願いします' };
  assert.equal(classifyExclusion(item, { config, laterSelfReply: () => true }).category, 'handled');
  assert.equal(classifyExclusion(item, { config, laterSelfReply: () => false }).exclude, false);
  for (const notification of [
    { title: 'ネットプリント 登録完了' },
    { title: 'networkprint プリント登録完了' },
    { title: 'カレンダー通知' },
    { sender: 'no-reply@example.com' },
  ]) assert.equal(classifyExclusion(notification, { config }).category, 'notification');
});

test('Gmailの社員メールはTo・Ccに社外宛先がある場合に自社送信と判定する', () => {
  const classify = fields => classifyExclusion({
    kind: 'gmail', from: '白川 <shirakawa.e@orgiast.jp>', ...fields,
  }, { config });
  assert.equal(classify({ to: 'kim@orgiast.jp' }).exclude, false);
  assert.equal(classify({
    to: 'kim@orgiast.jp,seisaku-team@orgiast.jp',
    cc: '"前の連絡先 old@example.co.jp" <colleague@ORGIAST.JP>',
  }).exclude, false);
  assert.equal(classify({}).exclude, false);
  assert.equal(classify({ to: '宛先非公開:;' }).exclude, false);
  assert.equal(classify({ to: 'x@example.co.jp', cc: 'seisaku-team@orgiast.jp' }).category, 'self-sent');
  assert.equal(classify({ to: 'kim@orgiast.jp', cc: '顧客 <x@example.co.jp>' }).category, 'self-sent');
  assert.equal(classify({ from: '制作 <SEISAKU-TEAM@ORGIAST.JP>' }).category, 'self-sent');
  assert.equal(classify({ labels: ['SENT'], to: 'kim@orgiast.jp' }).category, 'self-sent');
});

test('GmailのDRAFTは宛先にかかわらず自社送信として除外する', () => {
  const item = {
    from: '"株式会社オージャスト アサイングループ" <assing@orgiast.jp>',
    to: 'assing@orgiast.jp',
    subject: '【2027年3月・東京都】学会ブース設営のお仕事のご案内｜オージャスト',
    labels: ['DRAFT', 'IMPORTANT'],
  };
  assert.equal(isSelfSent(item, config), true);
  assert.deepEqual(classifyExclusion(item, { config }), {
    exclude: true,
    category: 'self-sent',
    reason: '自社の送信',
  });
});

test('画像やスタンプだけでも、直前の本文を配送する根拠がなければ渡す', () => {
  for (const text of ['', '  ', '（スタンプ）', '(sticker)', '[画像]']) {
    const item = { chatId: 'a', text };
    assert.equal(classifyExclusion(item, { config }).exclude, false);
    assert.equal(classifyExclusion(item, { config, priorTextDelivered: () => true }).category, 'sticker-image-empty');
  }
  assert.equal(classifyExclusion({ chatId: 'a', text: '[画像] 確認願います' }, { config, priorTextDelivered: () => true }).exclude, false);
  assert.equal(classifyExclusion({ kind: 'gmail', text: '' }, { config, priorTextDelivered: () => true }).exclude, false);
});

test('014-booth 正解データ全件で取りこぼし0、除外率50%以上', () => {
  const fixture = new URL('../fixtures/inbound-exclude-014-booth.jsonl', import.meta.url);
  const rows = fs.existsSync(fixture) ? fs.readFileSync(fixture, 'utf8').split(/\r?\n/).filter(line => line.trim()).map(JSON.parse) : [];
  let unnecessary = 0, excluded = 0, missed = 0;
  for (const row of rows) {
    const { label, reasonCategory } = row;
    assert.ok(['unneeded', 'reply', 'action'].includes(label), `unknown fixture label: ${label}`);
    const result = classifyExclusion(row.item ?? row, { config, laterSelfReply: () => reasonCategory === 'handled' });
    if (label === 'unneeded') {
      unnecessary++;
      excluded += Number(result.exclude);
    } else {
      missed += Number(result.exclude);
    }
  }
  const rate = unnecessary ? `${(100 * excluded / unnecessary).toFixed(1)}%` : '計測不可';
  console.log(`014-booth: unneeded ${excluded}/${unnecessary} (${rate})、reply+action 取りこぼし ${missed}/${rows.length - unnecessary}`);
  assert.equal(missed, 0);
  if (unnecessary) assert.ok(excluded / unnecessary >= 0.5);
});
