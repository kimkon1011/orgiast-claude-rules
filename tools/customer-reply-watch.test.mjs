import test from 'node:test';
import assert from 'node:assert/strict';
import { collectBeeper, collectLedgerPending, runWatch, maskSummary, addToLedger, toMarkdown } from './customer-reply-watch.mjs';

const now = new Date('2026-12-04T12:00:00Z');
const old = '2026-12-03T00:00:00Z';
const recent = '2026-12-04T00:00:00Z';
const config = { internalNames: ['社員A'], automatic: ['bot', 'noreply'], recruitment: ['応募', '面接', '履歴書', 'saiyo@'], noise: ['認証コード'], nexus: ['ネクサス', 'nxa'], nexusIncidents: ['トラブル', '障害', '不具合', 'クレーム', '遅延'] };
const apiFor = (chats, messages) => ({ getAccounts: async () => [{ accountID: 'a1', network: 'Facebook/Messenger' }], listChats: async () => ({ items: chats, hasMore: false }), listMessages: async id => ({ items: messages[id] || [] }) });
const scan = (chats, messages) => collectBeeper({ api: apiFor(chats, messages), since: new Date('2026-11-20'), minHours: 24, now, config });
const emptyGmail = () => ({ listThreads: async () => ({ threads: [] }), getThread: async () => ({ messages: [] }) });
const gmailWithThreads = (threads, hooks = {}) => () => ({
  listThreads: hooks.listThreads || (async () => ({ threads: Object.keys(threads).map(id => ({ id })) })),
  getThread: hooks.getThread || (async ({ threadId }) => ({ id: threadId, messages: threads[threadId] || [] })),
});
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
  const result = await runWatch({ now, config }, { beeper, gmailThreads: emptyGmail });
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
  await runWatch({ now, config }, { beeper: apiFor([], {}), gmailThreads: emptyGmail, spawnLedger: async () => { calls++; } });
  assert.equal(calls, 0);
  await addToLedger({ generatedAt: now.toISOString(), items: [{ id: 'crw-x', counterpart: '相手', channel: 'LINE', summary: '返答待ち', dueAt: old, overdue: true, kind: 'customer' }] }, { spawnLedger: async () => { calls++; return { ok: true }; } });
  assert.equal(calls, 1);
});

test('相手が最後の26時間前は出て、自社SENTが最後なら出ない', async () => {
  const inbound = { id: 'in', threadId: 'waiting', internalDate: String(now.getTime() - 26 * 3_600_000), from: '顧客 <x@example.com>', subject: 'Re: 確認', snippet: '返答をお願いします', labels: ['INBOX'] };
  const sent = { id: 'sent', threadId: 'done', internalDate: String(new Date('2026-12-04T03:00:00Z').getTime()), from: '担当 <staff@orgiast.jp>', subject: 'Re: 完了', labels: ['SENT'] };
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, {
    beeper: apiFor([], {}),
    gmailThreads: gmailWithThreads({ waiting: [inbound], done: [{ ...inbound, threadId: 'done' }, sent] }),
  });
  assert.deepEqual(result.items.map(item => item.conversationId), ['waiting']);
});

test('受信後が下書きだけならhasDraft付きで出る', async () => {
  const received = { id: 'received', threadId: 't', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 確認', snippet: '返答をお願いします', labels: ['INBOX'] };
  const draft = { id: 'draft', threadId: 't', internalDate: String(new Date('2026-12-04T03:00:00Z').getTime()), from: '担当 <staff@orgiast.jp>', subject: 'Re: 確認', labels: ['DRAFT'] };
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailThreads: gmailWithThreads({ t: [received, draft] }) });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].hasDraft, true);
  assert.equal(result.items[0].summary, '返答をお願いします');
  assert.match(toMarkdown(result), /下書きあり・未送信/);
});

test('24時間未満のスレッドは本文取得しない', async () => {
  const calls = [];
  const recentMessage = { id: 'recent', threadId: 'recent', internalDate: String(new Date(recent).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 確認', labels: ['INBOX'] };
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, {
    beeper: apiFor([], {}),
    gmailThreads: gmailWithThreads({}, {
      listThreads: async () => ({ threads: [{ id: 'recent' }] }),
      getThread: async options => { calls.push(options); return { id: 'recent', messages: [recentMessage] }; },
    }),
  });
  assert.equal(result.items.length, 0);
  assert.deepEqual(calls.map(call => call.withBody), [false]);
});

test('上限ページでnextPageTokenが残ると打ち切りを未確認表示する', async () => {
  const message = { id: 'm', threadId: 't', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 確認', snippet: '返答待ち', labels: ['INBOX'] };
  const result = await runWatch({ now, config, maxThreadPages: 1, mailUsers: ['x@orgiast.jp'] }, {
    beeper: apiFor([], {}),
    gmailThreads: gmailWithThreads({ t: [message] }, { listThreads: async () => ({ threads: [{ id: 't' }], nextPageToken: 'more' }) }),
  });
  assert.match(result.mailUnchecked[0], /打ち切り/);
  assert.match(toMarkdown(result), /メール未確認: .*打ち切り/);
});

test('メール一覧の検索式で自社とgoogle.comを除外する', async () => {
  let query;
  await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, {
    beeper: apiFor([], {}),
    gmailThreads: gmailWithThreads({}, { listThreads: async options => { query = options.query; return { threads: [] }; } }),
  });
  assert.match(query, /-from:orgiast\.jp/);
  assert.match(query, /-from:google\.com/);
});

test('打ち切り境目は各スレッドの最新時刻のうち最小になる', async () => {
  const message = (id, threadId, at) => ({ id, threadId, internalDate: String(new Date(at).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 確認', labels: ['INBOX'] });
  const result = await runWatch({ now, config, maxThreadPages: 1, mailUsers: ['x@orgiast.jp'] }, {
    beeper: apiFor([], {}),
    gmailThreads: gmailWithThreads({
      a: [message('a-old', 'a', '2026-04-10T00:00:00Z'), message('a-new', 'a', '2026-12-01T00:00:00Z')],
      b: [message('b-old', 'b', '2026-11-01T00:00:00Z'), message('b-new', 'b', '2026-12-02T00:00:00Z')],
    }, { listThreads: async () => ({ threads: [{ id: 'a' }, { id: 'b' }], nextPageToken: 'more' }) }),
  });
  assert.match(result.mailUnchecked[0], /2026\/12\/01 9:00より前は未確認/);
  assert.doesNotMatch(result.mailUnchecked[0], /2026\/4\/10/);
});

test('受信箱をまたぐ同じ相手と件名を新しい1件にまとめる', async () => {
  const messages = {
    'seisaku-team@orgiast.jp': { id: 'old', threadId: 'old-thread', internalDate: String(new Date('2026-12-02T00:00:00Z').getTime()), from: '宮本太一 <miyamoto@example.com>', subject: 'サウーナです。', snippet: '古い返答', labels: ['INBOX'] },
    'kim@orgiast.jp': { id: 'new', threadId: 'new-thread', internalDate: String(new Date(old).getTime()), from: '宮本太一 <miyamoto@example.com>', subject: 'Re: サウーナです。', snippet: '新しい返答', labels: ['INBOX'] },
  };
  const result = await runWatch({ now, config, mailUsers: Object.keys(messages) }, {
    beeper: apiFor([], {}),
    gmailThreads: user => ({
      listThreads: async () => ({ threads: [{ id: messages[user].threadId }] }),
      getThread: async () => ({ messages: [messages[user]] }),
    }),
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].summary, '新しい返答');
  assert.deepEqual(result.items[0].mailboxes, ['seisaku-team@orgiast.jp', 'kim@orgiast.jp']);
  assert.match(toMarkdown(result, { includeUnknown: true }), /- 受信箱: seisaku-team@orgiast\.jp, kim@orgiast\.jp/);
});

test('スレッド取得1件失敗を未確認にし、他の結果は残す', async () => {
  const message = { id: 'm', threadId: 'ok', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: 'Re: 確認', snippet: '返答待ち', labels: ['INBOX'] };
  const reader = gmailWithThreads({}, {
    listThreads: async () => ({ threads: [{ id: 'bad' }, { id: 'ok' }] }),
    getThread: async ({ threadId }) => {
      if (threadId === 'bad') throw new Error('timeout');
      return { id: 'ok', messages: [message] };
    },
  });
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailThreads: reader });
  assert.equal(result.items.length, 1);
  assert.match(result.mailUnchecked[0], /取得に失敗/);
});

test('Re:なし単発メールはunknownとしてMarkdown既定非表示', async () => {
  const message = { id: 'one', threadId: 'one', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: '確認', snippet: '確認願います', labels: ['INBOX'] };
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailThreads: gmailWithThreads({ one: [message] }) });
  assert.equal(result.items[0].kind, 'unknown');
  assert.doesNotMatch(toMarkdown(result), /## 1\. 確認/);
  assert.match(toMarkdown(result, { includeUnknown: true }), /## 1\. 確認/);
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

test('台帳: 受付日時が日付として読めない行でも例外を投げず期限を起点にする', async () => {
  const row = { id: 'bad', to: '八島', scope: 'external', status: '承認待ち', task: '返事待ち 未送信', requestedAt: '12/4 昼ごろ', updatedAt: '不明', dueAt: '2026-12-04T13:00:00Z', lastSentAt: '' };
  const hit = collectLedgerPending({ rows: [row], now });
  assert.equal(hit.length, 1);
  assert.equal(hit[0].lastAt, '2026-12-04T13:00:00.000Z');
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
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailThreads: emptyGmail, ledgerRows: async () => ({ rows, error: '' }), spawnLedger: async () => { ledgerCalls++; } });
  assert.equal(result.pendingCount, 1);
  assert.match(toMarkdown(result), /社内/);
  await addToLedger(result, { spawnLedger: async () => { ledgerCalls++; } });
  assert.equal(ledgerCalls, 0);
});
