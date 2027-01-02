import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/kaizen-106/incident-20261226.json', import.meta.url)));
import { checkMeetingLinkConflict, findExistingMeetingLinks, extractMeetingLinks, extractEventDates } from './meeting-link-check.mjs';

function options(row = fixture.outgoing[0]) {
  return {
    text: row.text, now: new Date(row.sentAt), selfSenderIDs: fixture.selfSenderIDs,
    fuwaSenderPrefix: fixture.fuwaSenderPrefix, readChat: id => fixture.chats[id],
    searchMessages: ({ query, cursor, direction, limit }) => {
      assert.equal(limit, 20);
      assert.equal(direction, cursor ? 'before' : undefined);
      const pages = fixture.searchPages[query] || [];
      return pages[cursor ? pages.findIndex(p => p.oldestCursor === cursor) + 1 : 0] || { items: [], hasMore: false };
    },
  };
}

for (const row of fixture.outgoing) test('会議リンク ' + row.id, async () => {
  const result = await checkMeetingLinkConflict(options(row));
  assert.equal(result.decision, row.expect.meetingLink);
  if (result.decision === 'conflict') {
    for (const word of ['主催者A', '2026-12-07', '瞑想会グループ', fixture.existingLink, fixture.wrongLink]) {
      assert.ok(result.message.includes(word));
    }
  }
});

test('2ページ目まで探し、古い投稿・自分・ふわ・別の日を除外', async () => {
  const opts = options();
  const result = await findExistingMeetingLinks(opts);
  assert.deepEqual(result.queries, ['12月27日', '12/27']);
  assert.equal(result.pages, 3);
  assert.equal(result.complete, true);
  assert.deepEqual(result.links.map(l => l.messageID), ['m-k1', 'm-k2']);
  const msg = { timestamp: opts.now.toISOString(), text: '12/27 ' + fixture.wrongLink };
  const check = await checkMeetingLinkConflict({ ...opts, searchMessages: args => {
    const page = opts.searchMessages(args);
    return { ...page, items: [...page.items, { ...msg, senderID: fixture.selfSenderIDs[0] },
      { ...msg, senderID: fixture.fuwaSenderPrefix + '1' }, { ...msg, text: '11/27 ' + fixture.wrongLink }] };
  } });
  assert.equal(check.decision, 'conflict');
});

test('他者の投稿がすべて未来なら該当リンクなし、now と同時なら照合する', async () => {
  const opts = options();
  const [post] = fixture.searchPages['12月27日'][1].items;
  const msg = { ...post, timestamp: new Date(opts.now.getTime() + 1).toISOString() };
  opts.searchMessages = () => ({ items: [msg], hasMore: false });
  assert.deepEqual(await checkMeetingLinkConflict(opts), { decision: 'ok', reason: '該当リンクなし' });
  msg.timestamp = opts.now.toISOString();
  assert.equal((await checkMeetingLinkConflict(opts)).decision, 'conflict');
});

test('再投稿が先に見つかっても初回の投稿者・日付・チャットを示す', async () => {
  const opts = options();
  const [later, first] = fixture.searchPages['12月27日'][1].items;
  const [other] = fixture.searchPages['12月27日'][0].items;
  const repost = { ...other, chatID: later.chatID, text: first.text };
  opts.searchMessages = () => ({ items: [repost, first, later], hasMore: false });
  const result = await checkMeetingLinkConflict(opts);
  assert.equal(result.decision, 'conflict');
  assert.ok(result.message.includes(first.senderName));
  assert.ok(result.message.includes('2026-12-07'));
  assert.ok(result.message.includes(fixture.chats[first.chatID].title));
});

test('例外はunknown、ページ上限・カーソル循環は未完了', async () => {
  const opts = options();
  assert.equal((await checkMeetingLinkConflict({ ...opts, searchMessages() { throw Error(); } })).decision, 'unknown');
  assert.equal((await findExistingMeetingLinks({ ...opts, maxPages: 1 })).complete, false);
  const result = await findExistingMeetingLinks({ ...opts, searchMessages: () => ({ items: [], hasMore: true, oldestCursor: 'same' }) });
  assert.equal(result.pages, 4);
  assert.equal(result.complete, false);
});

test('JST年越しと日付の重複、URL直後の時刻・日本語、サービス別の識別', () => {
  assert.deepEqual(extractEventDates('今日 明日 明後日 1/1 1月2日 2/31', { now: '2026-12-30T15:00Z' }),
    [{ month: 12, day: 31 }, { month: 1, day: 1 }, { month: 1, day: 2 }]);
  assert.equal(extractMeetingLinks(fixture.wrongLink + '19:45から')[0].url, fixture.wrongLink);
  assert.equal(extractMeetingLinks(fixture.existingLink + 'ミーティングID')[0].url, fixture.existingLink);
  assert.equal(extractMeetingLinks(fixture.existingLink + ' ' + fixture.existingLink.replace('zoom.us', 'us06web.zoom.us').split('?')[0]).length, 1);
  for (const base of ['https://teams.microsoft.com/l/meetup-join/', 'https://example.webex.com/meet/']) {
    const links = extractMeetingLinks(base + 'one ' + base + 'two');
    assert.equal(links.length, 2);
    assert.equal(links[1].url, base + 'two');
    assert.ok(!links[0].key.includes('https'));
  }
});
