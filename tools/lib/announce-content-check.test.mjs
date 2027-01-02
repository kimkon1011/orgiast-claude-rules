import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/kaizen-106/incident-20261226.json', import.meta.url)));
import { checkAnnouncementContent } from './announce-content-check.mjs';

for (const row of fixture.outgoing) test('案内内容 ' + row.id, () => {
  const { decision } = checkAnnouncementContent(row.text, { chatType: fixture.chats[row.chatID].type });
  // fixture の ok は対象外を含む送信可。
  assert.equal(decision === 'not-applicable' ? 'ok' : decision, row.expect.announceContent);
  if (row.id === 'soul-announce-full') assert.equal(decision, 'ok');
});

test('案内だけを対象にし、定型句では説明の文字数を満たせない', () => {
  const check = text => checkAnnouncementContent(text, { chatType: 'group' }).decision;
  for (const text of ['訂正です。' + fixture.wrongLink, 'お詫び ' + fixture.wrongLink, 'ありがとうございました', '今日のお知らせ']) {
    assert.equal(check(text), 'not-applicable');
  }
  assert.equal(check('明日20時開催 内容 オンライン Zoom 申込不要 途中参加・途中退出 よろしくお願いします AIが代理で送信'), 'missing');
  assert.equal(checkAnnouncementContent(fixture.wrongLink, { chatType: 'single' }).decision, 'not-applicable');
  assert.equal(check(fixture.wrongLink + '講師の方がこれまでの活動について実例をもとに話します。後半は参加者の皆さんとの意見交換です。'), 'ok');
});
