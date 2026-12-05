import test from 'node:test';
import assert from 'node:assert/strict';
import { collectBeeper, collectLedgerPending, runWatch, maskSummary, addToLedger, toMarkdown } from './customer-reply-watch.mjs';

const now = new Date('2026-12-04T12:00:00Z');
const old = '2026-12-03T00:00:00Z';
const recent = '2026-12-04T00:00:00Z';
const config = { internalNames: ['社員A'], automatic: ['bot', 'noreply'], recruitment: ['応募', '面接', '履歴書', 'saiyo@'], noise: ['認証コード'], nexus: ['ネクサス', 'nxa'], nexusIncidents: ['トラブル', '障害', '不具合', 'クレーム', '遅延'] };
const apiFor = (chats, messages) => ({ getAccounts: async () => [{ accountID: 'a1', network: 'Facebook/Messenger' }], listChats: async () => ({ items: chats, hasMore: false }), listMessages: async id => ({ items: messages[id] || [] }) });
const scan = (chats, messages) => collectBeeper({ api: apiFor(chats, messages), since: new Date('2026-11-20'), minHours: 24, now, config });

test('最後が自分なら出ず、相手の24時間以上だけ出る', async () => {
  const chats = [{ id: 'mine', title: '顧客', lastActivity: old, accountID: 'a1' }, { id: 'other', title: '顧客2', lastActivity: old, accountID: 'a1' }, { id: 'recent', title: '顧客3', lastActivity: recent, accountID: 'a1' }];
  const result = await scan(chats, { mine: [{ type: 'TEXT', isSender: true, timestamp: old, text: '返信' }], other: [{ type: 'TEXT', isSender: false, timestamp: old, text: '確認願います' }], recent: [{ type: 'TEXT', isSender: false, timestamp: recent, text: 'こんにちは' }] });
  assert.deepEqual(result.results.map(v => v.conversationId), ['other']);
});

test('ミュート・低優先度・メンションなしグループ・Discordも拾う', async () => {
  const chats = [{ id: 'd', title: 'グループ', lastActivity: old, accountID: 'd1', muted: true, priority: 'low', isGroup: true, mentioned: false }];
  const api = apiFor(chats, { d: [{ type: 'TEXT', isSender: false, timestamp: old, text: '返答待ち', senderName: '社外' }] });
  api.getAccounts = async () => [{ accountID: 'd1', network: 'Discord' }];
  const result = await collectBeeper({ api, since: new Date('2026-11-20'), minHours: 24, now, config });
  assert.equal(result.results.length, 1); assert.equal(result.results[0].channel, 'Discord');
});

test('東邦・採用・社内・bot・認証コードを除外し、ネクサスは障害時だけ残す', async () => {
  const names = ['東邦鋼業', '応募受付', '通常', '通知bot', 'SMS', 'ネクサス通常', 'ネクサス障害'];
  const chats = names.map((title, i) => ({ id: String(i), title, lastActivity: old, accountID: 'a1' }));
  const bodies = ['返事', '面接です', '返事', '通知', '認証コード 123456', '進捗です', '障害が発生しました'];
  const senders = ['外部', '外部', '社員A', '外部', '外部', '外部', '外部'];
  const messages = Object.fromEntries(chats.map((c, i) => [c.id, [{ type: 'TEXT', isSender: false, timestamp: old, text: bodies[i], senderName: senders[i] }]]));
  const result = await scan(chats, messages);
  assert.deepEqual(result.results.map(v => v.title), ['ネクサス障害']);
});

test('催促表現または連投をchaseにし、一覧先頭に並べる', async () => {
  const beeper = apiFor([{ id: 'normal', title: '通常', lastActivity: old, accountID: 'a1' }, { id: 'chase', title: '催促', lastActivity: old, accountID: 'a1' }], { normal: [{ type: 'TEXT', isSender: false, timestamp: old, text: 'お願いします' }], chase: [{ type: 'TEXT', isSender: false, timestamp: old, text: 'いかがでしょうか' }] });
  const result = await runWatch({ now, config }, { beeper, gmailSearch: async () => ({ messages: [] }) });
  assert.equal(result.items[0].title, '催促'); assert.equal(result.items[0].urgency, 'chase');
});

test('短い了解と添付のみは既定で除外し、includeAckでackとして出す', async () => {
  const chats = [{ id: 'ack', title: '顧客', lastActivity: old, accountID: 'a1' }, { id: 'image', title: '顧客2', lastActivity: old, accountID: 'a1' }];
  const messages = { ack: [{ type: 'TEXT', isSender: false, timestamp: old, text: '承知しました' }], image: [{ type: 'IMAGE', isSender: false, timestamp: old, text: '' }] };
  assert.equal((await scan(chats, messages)).results.length, 0);
  const result = await collectBeeper({ api: apiFor(chats, messages), since: new Date('2026-11-20'), minHours: 24, now, config, includeAck: true });
  assert.deepEqual(result.results.map(item => item.kind), ['ack', 'ack']);
});

test('3時間未満の連投はchaseにせず、3時間以上または催促語はchase', async () => {
  const chats = ['rapid', 'spaced', 'word'].map(id => ({ id, title: id, lastActivity: old, accountID: 'a1' }));
  const messages = {
    rapid: [{ type: 'TEXT', isSender: false, timestamp: '2026-12-02T22:00:00Z', text: '一' }, { type: 'TEXT', isSender: false, timestamp: old, text: '二' }],
    spaced: [{ type: 'TEXT', isSender: false, timestamp: '2026-12-02T18:00:00Z', text: '一' }, { type: 'TEXT', isSender: false, timestamp: old, text: '二' }],
    word: [{ type: 'TEXT', isSender: false, timestamp: old, text: 'ご確認いただけますか' }],
  };
  const result = await scan(chats, messages);
  assert.deepEqual(Object.fromEntries(result.results.map(item => [item.title, item.chase])), { rapid: false, spaced: true, word: true });
});

test('customerマーカーはチャットの社内名除外より優先し、最後が社内なら除外', async () => {
  const markedConfig = { ...config, customerMarkers: ['クライアント'] };
  const chats = [{ id: 'external', title: '社員A クライアント', lastActivity: old, accountID: 'a1' }, { id: 'internal', title: 'クライアント', lastActivity: old, accountID: 'a1' }];
  const result = await collectBeeper({ api: apiFor(chats, { external: [{ type: 'TEXT', isSender: false, timestamp: old, text: '質問', senderName: '顧客' }], internal: [{ type: 'TEXT', isSender: false, timestamp: old, text: '返信済み', senderName: '社員A' }] }), since: new Date('2026-11-20'), minHours: 24, now, config: markedConfig });
  assert.deepEqual(result.results.map(item => [item.conversationId, item.kind]), [['external', 'customer']]);
});

test('URLと6桁以上の数字をマスクする', () => assert.equal(maskSummary('URL https://example.com/x 番号1234567'), 'URL [URL] 番号[数字]'));

test('--ledger相当の指定なしでは子プロセスを呼ばず、指定時だけ呼べる', async () => {
  let calls = 0;
  await runWatch({ now, config }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages: [] }), spawnLedger: async () => { calls++; } });
  assert.equal(calls, 0);
  await addToLedger({ generatedAt: now.toISOString(), items: [{ id: 'crw-x', counterpart: '相手', channel: 'LINE', summary: '返答待ち', dueAt: old, overdue: true, kind: 'customer' }] }, { spawnLedger: async () => { calls++; return { ok: true }; } });
  assert.equal(calls, 1);
});

test('GmailのRe:メールをcustomerとして拾う', async () => {
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages: [{ id: 'm', threadId: 't', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 確認', snippet: 'お待ちしております', labels: [] }] }) });
  assert.equal(result.items.length, 1); assert.equal(result.items[0].source, 'gmail');
});

test('Gmailで同一スレッドに自社返信があればcustomerにする', async () => {
  const messages = [
    { id: 'sent', threadId: 't', internalDate: String(new Date('2026-12-02T00:00:00Z').getTime()), from: '担当 <staff@orgiast.jp>', subject: '確認', labels: ['SENT'] },
    { id: 'reply', threadId: 't', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: '確認', snippet: '返答です', labels: ['INBOX'] },
  ];
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages }) });
  assert.equal(result.items[0].kind, 'customer');
});

test('Gmailで受信後が下書きだけなら返事待ちに出し、下書きあり・未送信と表示する', async () => {
  const messages = [
    { id: 'received', threadId: 't', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 確認', snippet: '返答をお願いします', labels: ['INBOX'] },
    { id: 'draft', threadId: 't', internalDate: String(new Date('2026-12-04T03:00:00Z').getTime()), from: '担当 <staff@orgiast.jp>', subject: 'Re: 確認', snippet: '未送信の返答案', labels: ['DRAFT'] },
  ];
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages }) });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].hasDraft, true);
  assert.equal(result.items[0].summary, '返答をお願いします');
  assert.match(toMarkdown(result), /下書きあり・未送信/);
});

test('Gmailで受信後に送信済みメールがあれば返事待ちに出さない', async () => {
  const messages = [
    { id: 'received', threadId: 't', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 確認', snippet: '返答をお願いします', labels: ['INBOX'] },
    { id: 'sent', threadId: 't', internalDate: String(new Date('2026-12-04T03:00:00Z').getTime()), from: '担当 <staff@orgiast.jp>', subject: 'Re: 確認', snippet: '送信済みの返答', labels: ['SENT'] },
  ];
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages }) });
  assert.equal(result.items.length, 0);
});

test('Re:なし単発メルマガとList-Unsubscribe付きメールを除外する', async () => {
  const messages = [
    { id: 'news', threadId: 'news', internalDate: String(new Date(old).getTime()), from: 'ニュース事務局 <news@example.com>', subject: '今月の特集', labels: ['INBOX'] },
    { id: 'list', threadId: 'list', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: 'Re: ご連絡', listUnsubscribe: '<mailto:off@example.com>', labels: ['INBOX'] },
  ];
  const result = await runWatch({ now, config, includeUnknown: true, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages }) });
  assert.equal(result.items.length, 0);
});

test('Re:なし単発メールは既定Markdownで非表示、includeUnknownで表示しledgerには流さない', async () => {
  const message = { id: 'one', threadId: 'one', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: '確認', labels: ['INBOX'] };
  const deps = { beeper: apiFor([], {}), gmailSearch: async () => ({ messages: [message] }) };
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, deps);
  assert.equal(result.items[0].kind, 'unknown');
  assert.doesNotMatch(toMarkdown(result), /## 1\. 確認/);
  assert.match(toMarkdown(result, { includeUnknown: true }), /## 1\. 確認/);
  let calls = 0;
  await addToLedger(result, { spawnLedger: async () => { calls++; } });
  assert.equal(calls, 0);
});

test('Gmailのmessages戻り形をページングし、検索で送信済みを除外する', async () => {
  const calls = [];
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailSearch: async options => {
    calls.push(options);
    return options.pageToken ? { messages: [{ id: 'm', threadId: 't', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 質問', snippet: '回答ください', labels: ['INBOX'] }] } : { messages: [], nextPageToken: 'p2' };
  } });
  assert.equal(result.mailCount, 1);
  assert.equal(calls.length, 2);
  assert.match(calls[0].query, /-in:drafts/);
  assert.doesNotMatch(calls[0].query, /-in:sent/);
});

test('listChatsをitems形式で2ページ取得し、古いチャットはメッセージを読まない', async () => {
  const calls = [];
  const api = {
    getAccounts: async () => [{ accountID: 'a1', network: 'line' }],
    listChats: async options => {
      calls.push(options);
      return options.cursor
        ? { items: [{ id: 'old-chat', title: '古い', accountID: 'a1', lastActivity: '2026-11-01T00:00:00Z' }], hasMore: false }
        : { items: [{ id: 'new-chat', title: '新しい', accountID: 'a1', lastActivity: old }], hasMore: true, oldestCursor: 'c2' };
    },
    listMessages: async id => {
      assert.equal(id, 'new-chat');
      return { items: [{ type: 'TEXT', isSender: false, timestamp: old, text: '返答待ち' }] };
    },
  };
  const result = await collectBeeper({ api, since: new Date('2026-11-20'), minHours: 24, now, config });
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].channel, 'LINE');
  assert.deepEqual(calls, [{ limit: 200, cursor: undefined, direction: undefined }, { limit: 200, cursor: 'c2', direction: 'before' }]);
});

test('listMessages失敗は1回リトライし、再失敗ならuncheckedに残す', async () => {
  let attempts = 0;
  const api = apiFor([{ id: 'broken', title: '取得失敗', accountID: 'a1', lastActivity: old }], {});
  api.listMessages = async () => { attempts++; throw new Error('timeout'); };
  const result = await collectBeeper({ api, since: new Date('2026-11-20'), minHours: 24, now, config });
  assert.equal(attempts, 2);
  assert.deepEqual(result.unchecked, [{ chatId: 'broken', title: '取得失敗', reason: 'timeout' }]);
});

test('台帳: 社内の返事待ち・未送信は期限2時間前を過ぎたら拾い、前なら拾わない', async () => {
  const mk = over => ({ id: 'L1', to: '大平', scope: 'internal', channel: 'discord', status: '承認待ち', task: '大平さんへ返事（カード待ち・未送信）', requestedAt: '2026-12-04T10:00:00Z', dueAt: '2026-12-04T13:00:00Z', lastSentAt: '', ...over });
  const hit = collectLedgerPending({ rows: [mk()], now });
  assert.equal(hit.length, 1); assert.equal(hit[0].kind, 'pending'); assert.equal(hit[0].scope, 'internal');
  assert.equal(collectLedgerPending({ rows: [mk({ dueAt: '2026-12-04T15:00:00Z' })], now }).length, 0);
});

test('台帳: 送信済み・完了・無関係な行は拾わず、社外の返事待ちは拾う', async () => {
  const base = { scope: 'external', status: '依頼中', requestedAt: '2026-12-04T00:00:00Z', dueAt: '2026-12-04T11:00:00Z', lastSentAt: '' };
  const rows = [
    { ...base, id: 'sent', task: '返事待ち 未送信', lastSentAt: '2026-12-04T05:00:00Z' },
    { ...base, id: 'done', task: '返事待ち 未送信', status: '完了' },
    { ...base, id: 'other', task: '書類を印刷する' },
    { ...base, id: 'ext', task: 'お客様への返事が未送信（送信可否カードの答えがない）' },
  ];
  assert.deepEqual(collectLedgerPending({ rows, now }).map(v => v.ledgerId), ['ext']);
});

test('runWatch: 台帳の返事待ちが一覧・通知対象に入り、台帳へ再追加しない', async () => {
  const rows = [{ id: 'L2', to: '古川', scope: 'internal', channel: 'beeper', status: '承認待ち', task: '返事待ち 未送信', requestedAt: '2026-12-04T09:00:00Z', dueAt: '2026-12-04T13:00:00Z' }];
  let ledgerCalls = 0;
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages: [] }), ledgerRows: async () => ({ rows, error: '' }), spawnLedger: async () => { ledgerCalls++; } });
  assert.equal(result.pendingCount, 1);
  assert.match(toMarkdown(result), /社内/);
  await addToLedger(result, { spawnLedger: async () => { ledgerCalls++; } });
  assert.equal(ledgerCalls, 0);
});
