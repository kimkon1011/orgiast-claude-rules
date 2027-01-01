import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyExclusion } from './lib/inbound-exclude.mjs';
import { makeRuntimeDeps, buildClassifyPrompt, cleanupState, collectNew, initialState, isGmailNoise, retryDispatches, routeItems, ruleRoute, parseRoute, run, writeDigest } from './inbound-router.mjs';

test('アサイングループの募集メールだけを差出人と件名の組み合わせで除外する', () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const from = 'assing@orgiast.jp';
  const subject = '【2027年3月・茨城県】学会ブース設営のお仕事のご案内｜オージャスト';
  assert.equal(isGmailNoise({ from, subject }, actual), true);
  assert.equal(isGmailNoise({ from: '"株式会社オージャスト アサイングループ" <ASSING@orgiast.jp>', subject }, actual), true);
  assert.equal(isGmailNoise({ from, subject: '【ご相談】来月の人員について' }, actual), false);
  assert.equal(isGmailNoise({ from: 'partner@example.com', subject }, actual), false);
  assert.equal(isGmailNoise({ from: 'passing@orgiast.jp', subject }, actual), false);
  assert.equal(isGmailNoise({ from, subject }, {}), false);
});

const NOW = Date.parse('2026-11-23T06:10:00.000Z');
const config = {
  dispatchMethod: 'fleet-mail',
  excludeNetworks: ['ChatGPT Dots', 'Grok Bot', 'Muse'],
  routes: {
    learning: { pc: '000', target: '000KimPC', session: 'session-1', cwd: 'C:\\work', description: 'あつまる石井塾 ラーニング勉強会（陽介さん・健作さん）' },
    sales: { pc: '011', target: '作業用011', cwd: 'C:\\work', description: '新規問い合わせ・見積（ブース以外の営業案件）' },
    'discord-existing': { pc: '000', target: '000KimPC', cwd: 'C:\\work', description: 'Discord の既存自動応答（OrgiastDiscordAutoReply が全件対応、二重配送防止のため dispatch:false）', dispatch: false }
  },
  rules: [
    { route: 'discord-existing', networks: ['Discord'] },
    { route: 'learning', chatIds: ['!ChIBuV99wU4lPhmKYZzu:beeper.local'], includes: ['石井塾'], matchBody: true }
  ]
};
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'inbound-router-'));
const baseDeps = overrides => ({
  getAccounts: async () => [], listChats: async () => ({ items: [], hasMore: false }), listMessages: async () => ({ items: [], hasMore: false }),
  searchGmail: async () => ({ messages: [] }), classify: async () => '{"route":"unknown"}', sendFleet: async () => ({ id: 'mail-1', method: 'fleet-mail' }), launchLocal: async () => ({ id: 'local-1', method: 'local-hidden' }), statusFleet: async () => 'done', statusLocal: async () => 'done', ...overrides
});
const options = home => ({ home, stateFile: path.join(home, '.claude', 'inbound-router', 'state.json'), config, now: NOW, dryRun: true });

test('AI廃人部だけ本人・全員への言及がない投稿を除外し、対応済みを優先する', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const chatId = '!MVWhzPFb9CA9uTB5z2E2:beeper.local';
  const item = { chatId, text: 'これは雑談の例文です' };
  assert.deepEqual(classifyExclusion(item, { config }), { exclude: true, category: 'notification', reason: '雑談グループで本人への言及なし' });
  assert.equal(classifyExclusion({ chatId }, { config }).category, 'notification');
  for (const text of ['キムさん、例文です', '@全員 例文です']) {
    assert.equal(classifyExclusion({ chatId, text }, { config }).exclude, false);
  }
  assert.equal(classifyExclusion({ chatId, body: 'Hi KIMKON!' }, { config }).exclude, false);
  assert.equal(classifyExclusion({ ...item, chatId: chatId + '2' }, { config }).exclude, false);
  assert.equal(classifyExclusion({ body: item.text }, { config }).exclude, false);
  assert.equal(classifyExclusion(item, { config, laterSelfReply: () => true }).category, 'handled');
  for (const group of [{ chatId }, { chatId, mentions: [] }]) {
    assert.equal(classifyExclusion(item, { config: { ...config, quietGroups: [group] } }).exclude, false);
  }
});

test('AI廃人部の雑談は収集時に除外し、配送も unknown も作らない', async () => {
  const config = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const state = initialState();
  const timestamp = new Date(NOW).toISOString();
  const result = await collectNew({ state, config, since: NOW - 3600_000, until: NOW, deps: baseDeps({
    getAccounts: async () => [{ accountID: 'human', network: 'LINE' }],
    listChats: async () => ({ items: [{ id: '!MVWhzPFb9CA9uTB5z2E2:beeper.local', accountID: 'human', network: 'LINE', lastActivity: timestamp }], hasMore: false }),
    listMessages: async () => ({ items: [{ id: 'chat', timestamp, text: 'これは雑談の例文です' }], hasMore: false })
  }) });
  assert.deepEqual([...result.exclusions.values()], ['notification']);
  assert.deepEqual(result.items, []);
  assert.deepEqual(state.dispatches, []);
  assert.deepEqual(state.unknown, []);
});

test('自動通知5件を除外し、同じ差出人の入金・承認・予定・警報・決済失敗は残す', () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const demand = 'demand_systeminfo@n-techno.co.jp';
  const bank = 'customer2@cc.paypay-bank.co.jp';
  const invoice = 'invoice+statements@supabase.com';
  for (const [from, subject] of [
    [demand, '昨日の電気レポート'], [demand, 'スマートクロックメール'],
    [bank, '【Ｖｉｓａデビット】ご利用代金お引き落としのお知らせ'],
    [invoice, 'Payment received for Supabase'], ['support@subline.jp', 'ポイントがオートチャージされました']
  ]) {
    assert.equal(isGmailNoise({ from, subject }, actual), true, subject);
    assert.equal(isGmailNoise({ from: 'x' + from, subject }, actual), false, subject);
  }
  for (const [from, subject] of [
    [bank, '振込入金のご連絡'], [bank, '［ＢＡ−ＰＬＵＳ］ＷＥＢ総振承認依頼のお知らせ'], [bank, '引落予定のご案内'],
    [demand, 'デマンド警報のお知らせ'], [invoice, 'Your payment failed']
  ]) assert.equal(isGmailNoise({ from, subject }, actual), false, subject);
});

test('実設定は learning と discord-existing 以外を @rules-repo にする', () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  for (const [name, route] of Object.entries(actual.routes)) {
    if (!['learning', 'discord-existing'].includes(name)) assert.equal(route.cwd, '@rules-repo', name);
  }
});

test('私的チャット3件はminpakuキャッシュよりpersonalを優先し配送しない', async () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const state = initialState();
  const items = ['!s1KqeEy97DR7RxGgUclh:beeper.local', '!oSOhbcrEGrSdAa0cLMfo:beeper.local', '!6s2UH20XGSIGWcx1RUqB:beeper.local'].map(chatId => ({ kind: 'beeper', chatId, network: 'LINE', title: '民泊', sender: '友人', text: '連絡' }));
  for (const item of items) state.threadRoutes[`beeper:${item.chatId}`] = 'minpaku';
  let calls = 0;
  const routed = await routeItems(items, { config: actual, state, classify: async () => { calls++; return '{"route":"minpaku","confidence":1}'; } });
  for (const item of items) {
    assert.equal(ruleRoute(item, actual, state), 'personal');
    assert.equal(routed.routesByItem.get(item), 'personal');
    assert.equal(state.threadRoutes[`beeper:${item.chatId}`], 'minpaku');
  }
  assert.equal(calls, 0);
  assert.deepEqual(routed.groups, {});
  assert.deepEqual(routed.unknown, []);
});

test('chatTitles一致なら未知のchatIdでもpersonal（threadRoutesにminpakuが記憶されていても上書き）', async () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const state = initialState();
  const item = { kind: 'beeper', chatId: '!new-chat-id:beeper.local', network: 'LINE', title: '東邦ハイツ301', sender: '友人', text: '連絡' };
  state.threadRoutes[`beeper:${item.chatId}`] = 'minpaku';
  let calls = 0;
  const routed = await routeItems([item], { config: actual, state, classify: async () => { calls++; return '{"route":"minpaku","confidence":1}'; } });
  assert.equal(ruleRoute(item, actual, state), 'personal');
  assert.equal(routed.routesByItem.get(item), 'personal');
  assert.equal(state.threadRoutes[`beeper:${item.chatId}`], 'minpaku');
  assert.equal(calls, 0);
  assert.deepEqual(routed.groups, {});
  assert.deepEqual(routed.unknown, []);
});

test('chatTitlesは完全一致のみで「東邦ハイツ211」はpersonalにならない', () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const state = initialState();
  assert.equal(ruleRoute({ kind: 'beeper', chatId: 'x', title: '東邦ハイツ211', sender: '' }, actual, state), null);
});

test('chatTitlesは部分一致にしないので「東邦ハイツ301の件」はpersonalにならない', () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const state = initialState();
  assert.equal(ruleRoute({ kind: 'beeper', chatId: 'x', title: '東邦ハイツ301の件', sender: '' }, actual, state), null);
});

test('chatTitlesだけのルールが後段includesループで「全一致」として無関係のitemをpersonalにしない', () => {
  const scoped = {
    routes: { personal: { dispatch: false }, minpaku: {} },
    rules: [
      { route: 'personal', chatTitles: ['家族グループ'] },
      { route: 'minpaku', includes: ['民泊'] },
    ]
  };
  const state = initialState();
  // chatTitles一致は先頭ループでpersonalになる
  assert.equal(ruleRoute({ kind: 'beeper', chatId: 'x', title: '家族グループ', sender: '' }, scoped, state), 'personal');
  // 無関係のtitleは後段ループでincludesが効く
  assert.equal(ruleRoute({ kind: 'beeper', chatId: 'x', title: '民泊の予約', sender: '' }, scoped, state), 'minpaku');
  // chatTitlesだけのルールが後段で「includes空＝全一致」として扱われない
  const routes = { ...scoped.routes };
  const state2 = initialState();
  state2.threadRoutes['beeper:x'] = undefined; // no cached route
  assert.equal(ruleRoute({ kind: 'beeper', chatId: 'x', title: '無関係な雑談', sender: '友人' }, scoped, state2), null);
});

test('chatIds不一致ではキャッシュがincludesより優先され未キャッシュは既存ルールへ進む', async () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const item = { kind: 'beeper', chatId: 'other-chat', title: '問い合わせ', sender: '取引先', text: '' };
  const state = initialState();
  state.threadRoutes['beeper:other-chat'] = 'minpaku';
  let calls = 0;
  const routed = await routeItems([item], { config: actual, state, classify: async () => { calls++; return '{"route":"unknown"}'; } });
  assert.equal(routed.routesByItem.get(item), 'minpaku');
  assert.deepEqual(routed.groups.minpaku, [item]);
  assert.equal(calls, 0);
  assert.equal(ruleRoute(item, actual, initialState()), 'sales');
  assert.equal(ruleRoute({ ...item, title: '雑談' }, actual, initialState()), null);
});

test('chatIdsのキャッシュ優先にはnetworks条件も必要で大文字小文字は区別しない', () => {
  const scoped = { routes: { personal: { dispatch: false }, minpaku: {} }, rules: [{ route: 'personal', chatIds: ['private-chat'], networks: ['LINE'] }] };
  const state = initialState();
  state.threadRoutes['beeper:private-chat'] = 'minpaku';
  const item = { kind: 'beeper', chatId: 'private-chat', title: '', sender: '', text: '' };
  assert.equal(ruleRoute({ ...item, network: 'line' }, scoped, state), 'personal');
  assert.equal(ruleRoute({ ...item, network: 'Messenger' }, scoped, state), 'minpaku');
  assert.equal(ruleRoute(item, scoped, state), 'minpaku');
  assert.equal(ruleRoute({ ...item, network: 'Messenger' }, scoped, initialState()), null);
});

test('新着0件で llm-ask と fleet-mail を呼ばない', async () => {
  let classify = 0, fleet = 0; const home = temp();
  const result = await run(options(home), baseDeps({ classify: async () => { classify++; }, sendFleet: async () => { fleet++; }, statusFleet: async () => { fleet++; return 'pending'; } }));
  assert.equal(result.new.beeper + result.new.gmail, 0); assert.equal(classify, 0); assert.equal(fleet, 0);
});

test('送信直後の新着0件では状態照会を含めfleet-mailを呼ばない', async () => {
  const home = temp(), stateFile = path.join(home, 'state.json'), state = initialState();
  state.dispatches.push({ id: 'recent', route: 'sales', status: 'sent', sentAt: NOW - 60_000, attempts: 1 });
  fs.writeFileSync(stateFile, JSON.stringify(state));
  let calls = 0;
  const result = await run({ ...options(home), stateFile }, baseDeps({
    classify: async () => { calls++; }, sendFleet: async () => { calls++; }, statusFleet: async () => { calls++; return 'pending'; }
  }));
  assert.equal(calls, 0);
  assert.deepEqual(result.calls, { classify: 0, fleetSend: 0, fleetStatus: 0 });
  assert.deepEqual(result.routed, {});
});

test('明示したsinceMinutesは読取位置を遡り既読IDを重複配送しない', async () => {
  const home = temp(), stateFile = path.join(home, 'state.json'), state = initialState();
  state.sources = { beeper: NOW - 60_000, 'gmail:kim@orgiast.jp': NOW - 60_000, 'gmail:seisaku-team@orgiast.jp': NOW - 60_000 };
  state.seen['gmail:kim@orgiast.jp:seen'] = NOW - 60_000;
  fs.writeFileSync(stateFile, JSON.stringify(state));
  const queries = [];
  const result = await run({ ...options(home), stateFile, sinceMinutes: 240 }, baseDeps({
    searchGmail: async ({ query, user, skipId }) => {
      queries.push(query);
      if (user !== 'kim@orgiast.jp') return { messages: [] };
      return { messages: ['seen', 'unseen'].filter(id => !skipId(id)).map(id => ({ id, threadId: id, internalDate: NOW - 120 * 60_000, from: 'a@example.com', subject: '石井塾', body: '' })) };
    }
  }));
  assert.ok(queries.every(query => query.includes(`after:${Math.floor((NOW - 241 * 60_000) / 1000)}`)));
  assert.equal(result.new.gmail, 1);
  assert.equal(result.routed.learning, 1);
});

test('Messenger 講師グループ chatID は learning の 000 session 付き', async () => {
  const state = initialState(), item = { kind: 'beeper', source: 'beeper:x', id: 'm1', chatId: '!ChIBuV99wU4lPhmKYZzu:beeper.local', title: '講師', sender: '陽介', text: '日程', time: new Date(NOW).toISOString() };
  const routed = await routeItems([item], { config, state, classify: async () => { throw new Error('unexpected'); } });
  assert.equal(routed.groups.learning.length, 1); assert.equal(config.routes.learning.pc, '000'); assert.equal(config.routes.learning.session, 'session-1');
});

test('自分の送信と除外ネットワークは無視', async () => {
  const state = initialState();
  const result = await collectNew({ state, config, since: NOW - 3600_000, until: NOW, deps: baseDeps({
    getAccounts: async () => [{ accountID: 'human', network: 'Messenger' }, { accountID: 'ai', network: 'Muse' }],
    listChats: async () => ({ items: [{ id: 'h', accountID: 'human', network: 'Messenger', lastActivity: new Date(NOW).toISOString() }, { id: 'ai', accountID: 'ai', network: 'Muse', lastActivity: new Date(NOW).toISOString() }], hasMore: false }),
    listMessages: async id => ({ items: id === 'h' ? [{ id: 'mine', isSender: true, timestamp: new Date(NOW).toISOString(), text: 'x' }] : [{ id: 'other', timestamp: new Date(NOW).toISOString(), text: 'x' }], hasMore: false })
  }) });
  assert.equal(result.items.length, 0);
});

test('ルール不一致は llm-ask、失敗時 unknown', async () => {
  const item = { kind: 'gmail', source: 'gmail:x', id: 'x', mailbox: 'x', threadId: 't', title: '無題', sender: 'a', text: 'z' };
  let calls = 0; const ok = await routeItems([item], { config, state: initialState(), classify: async () => { calls++; return '{"route":"sales","confidence":0.9}'; } }); assert.equal(calls, 1); assert.equal(ok.groups.sales.length, 1);
  const ng = await routeItems([item], { config, state: initialState(), classify: async () => { throw new Error('down'); } }); assert.equal(ng.unknown.length, 1);
});

test('60分未完了で再投入、3回で unknown', async () => {
  const state = initialState(); state.__file = path.join(temp(), 'state.json'); state.dispatches.push({ id: 'd1', method: 'fleet-mail', route: 'sales', pc: '011', itemKeys: ['x'], items: [], sentAt: NOW - 61 * 60_000, attempts: 2, status: 'sent' });
  let sent = 0; const plans = []; await retryDispatches(state, { now: NOW, deps: baseDeps({ statusFleet: async () => 'pending', sendFleet: async () => { sent++; return { id: 'd2', method: 'fleet-mail' }; } }), config, dryRun: false, plans }); assert.equal(sent, 1); assert.equal(state.dispatches[0].attempts, 3);
  state.dispatches[0].sentAt = NOW - 61 * 60_000; await retryDispatches(state, { now: NOW, deps: baseDeps({ statusFleet: async () => 'pending' }), config, dryRun: false, plans }); assert.equal(state.dispatches[0].status, 'abandoned'); assert.equal(state.unknown[0].reason, '渡したが未着手');
});

test('再送の sendFleet が throw しても run() は status=partial で返り failures に source retry:toho が載る', async () => {
  const home = temp(), stateFile = path.join(home, 'state.json'), state = initialState();
  state.dispatches.push({ id: 'd1', method: 'fleet-mail', route: 'toho', pc: '999', itemKeys: ['x'], items: [], sentAt: NOW - 61 * 60_000, attempts: 0, status: 'failed' });
  fs.writeFileSync(stateFile, JSON.stringify(state));

  const testConfig = {
    ...config,
    routes: {
      ...config.routes,
      toho: { pc: '999', target: '作業用999', cwd: 'C:\\work', description: '東邦鋼業' }
    }
  };

  const result = await run({
    ...options(home),
    stateFile,
    now: NOW + 61 * 60_000,
    dryRun: false,
    config: testConfig
  }, baseDeps({
    searchGmail: async () => ({ messages: [] }),
    statusFleet: async () => 'failed',
    sendFleet: async () => { throw new Error('fleet_mail_error: test error'); }
  }));

  assert.equal(result.status, 'partial');
  assert.ok(result.failures.some(f => f.source === 'retry:toho'));

  // dispatchesの状態も確認
  const updatedState = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const dispatch = updatedState.dispatches[0];
  assert.equal(dispatch.attempts, 1);
  assert.equal(dispatch.status, 'failed');
});

test('3回失敗後の次回で abandoned になり unknown に積まれる', async () => {
  const state = initialState(); state.__file = path.join(temp(), 'state.json');
  state.dispatches.push({ id: 'd1', method: 'fleet-mail', route: 'toho', pc: '011', itemKeys: ['x'], items: [], sentAt: NOW - 61 * 60_000, attempts: 3, status: 'failed' });

  const plans = [];
  await retryDispatches(state, { now: NOW, deps: baseDeps({ statusFleet: async () => 'pending' }), config, dryRun: false, plans });

  assert.equal(state.dispatches[0].status, 'abandoned');
  assert.equal(state.unknown.length, 1);
  assert.equal(state.unknown[0].id, 'abandoned:d1');
});

test('code の無い Error の message が failures の code に残る', async () => {
  const state = initialState(); state.__file = path.join(temp(), 'state.json');
  state.dispatches.push({ id: 'd1', method: 'fleet-mail', route: 'toho', pc: '011', itemKeys: ['x'], items: [], sentAt: NOW - 61 * 60_000, attempts: 0, status: 'sent' });

  const failures = [];
  const plans = [];
  await retryDispatches(state, { now: NOW, deps: baseDeps({
    statusFleet: async () => 'pending',
    sendFleet: async () => { throw new Error('test error message'); }
  }), config, dryRun: false, plans, failures });

  assert.equal(failures.length, 1);
  assert.equal(failures[0].source, 'retry:toho');
  assert.equal(failures[0].code, 'test error message');
});

test('9/15/21時の見回りで summary の他行を保持', () => {
  const dir = temp(), state = initialState(); state.unknown.push({ id: 'u', item: { kind: 'gmail', mailbox: 'kim@orgiast.jp', title: '要返信', sender: 'x', time: new Date(NOW).toISOString(), text: 'こんにちは' }, candidates: ['sales'] }); fs.writeFileSync(path.join(dir, 'summary.md'), '| name | last | status | count | file |\n|---|---|---|---:|---|\n| other | x | ok | 0 | a |\n');
  const file = writeDigest({ state, now: NOW, reportDir: dir }); assert.ok(file); const summary = fs.readFileSync(path.join(dir, 'summary.md'), 'utf8'); assert.match(summary, /\| other \|/); assert.match(summary, /\| inbound-router \|/); assert.ok(fs.existsSync(path.join(dir, 'latest-inbound-router.md')));
});

test('12/14の25件相当はEO Tokyo Centralの2件だけが要判断になる', async () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const state = initialState();
  const mail = [
    ['biz', '【ビジプリ】お知らせ', 'ビジプリ <info@biz.example>', '今月の MAILMAGAZINE'],
    ['povo', '【povo】トッピング購入完了のお知らせ', 'info@povo.example', '購入手続きが完了しました'],
    ['bank', '［ＢＡ－ＰＬＵＳ］ＷＥＢ総振承認依頼のお知らせ', 'customer2@cc.paypay-bank.co.jp', '振込をご確認ください'],
  ];
  const chats = [
    { id: 'line-keiri', network: 'LINE', sender: '河原木', messages: [
      ...Array(12).fill('振込の承認をお願いします'),
      '  Missed voice call  ', '',
    ] },
    { id: 'discord-keiri', network: 'Discord', sender: '河原木智恵…', messages: ['振込のご確認をお願いします', '   '] },
    { id: 'official', network: 'LINE', sender: 'ONENESS JAPAN公式LINE', messages: ['キャンペーンのご案内'] },
    { id: 'invite', network: 'LINE', sender: 'ハッピーご招待', messages: ['本町倶楽部の優待案内'] },
    { id: 'eo', network: 'LINE', sender: 'EO Tokyo Central', messages: ['今月のお知らせ', '来月のお知らせ'] },
    { id: 'family', network: 'LINE', sender: '野村篤男', messages: ['連絡です', '確認をお願いします'] },
  ];
  const byChat = new Map(chats.map(chat => [chat.id, chat]));
  state.threadRoutes['beeper:family'] = 'sales';
  const collected = await collectNew({
    state, config: actual, since: NOW - 60_000, until: NOW,
    deps: baseDeps({
      listChats: async () => ({ items: chats.map(chat => ({ id: chat.id, network: chat.network, title: chat.sender, lastActivity: NOW })) }),
      listMessages: async id => ({ items: byChat.get(id).messages.map((text, i) => ({
        id: String(i), timestamp: NOW, senderName: byChat.get(id).sender, text,
      })) }),
      searchGmail: async ({ user }) => ({ messages: user === 'kim@orgiast.jp'
        ? mail.map(([id, subject, from, body]) => ({ id, threadId: id, subject, from, body, internalDate: NOW }))
        : [] }),
    }),
  });
  assert.deepEqual(collected.failures, []);
  assert.equal(collected.read.length, 25);
  assert.equal(collected.counts.noise, 5);
  assert.deepEqual([...collected.exclusions.values()].sort(), Array(5).fill('notification'));

  const classified = [];
  const routed = await routeItems(collected.items, {
    config: actual, state,
    classify: async item => { classified.push(item.chatId); return '{"route":"unknown"}'; },
  });
  assert.deepEqual(classified, ['eo']);
  assert.deepEqual(routed.unknown.map(item => item.chatId), ['eo', 'eo']);
  const routes = [...routed.routesByItem.values()];
  assert.equal(routes.filter(route => route === 'keiri').length, 16);
  assert.equal(routes.filter(route => route === 'personal').length, 2);
  assert.deepEqual(Object.keys(routed.groups), ['keiri']);
  assert.equal(routed.groups.keiri.length, 16);
});

test('銀行の経理ルールは対象ドメインと件名の両方を確認する', () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const item = { kind: 'gmail', sender: '楽天銀行 <notice@rakuten-bank.co.jp>', title: '承認依頼', text: '' };
  const state = initialState();
  assert.equal(ruleRoute(item, actual, state), 'keiri');
  assert.equal(ruleRoute({ ...item, title: '総振のお知らせ' }, actual, state), 'keiri');
  assert.equal(ruleRoute({ ...item, title: '残高のお知らせ' }, actual, state), null);
  assert.equal(ruleRoute({ ...item, sender: 'paypay-bank.co.jp <notice@paypay-bank.co.jp.example>' }, actual, state), null);
  assert.equal(ruleRoute({ ...item, kind: 'beeper' }, actual, state), null);
  assert.equal(isGmailNoise({ from: 'info@example.com', subject: '12月のmailmagazine' }, actual), true);
  assert.equal(isGmailNoise({ from: 'info@example.com', subject: '【povo】本人確認のお願い' }, actual), false);
});

test('Gmail noise 除外と取得失敗時の読取位置据え置き', async () => {
  const state = initialState(), old = NOW - 7200_000; state.sources['gmail:kim@orgiast.jp'] = old; let calls = 0;
  const result = await collectNew({ state, config, since: old, until: NOW, deps: baseDeps({ searchGmail: async ({ user }) => { calls++; if (user === 'kim@orgiast.jp') throw Object.assign(new Error('down'), { code: 'DOWN' }); return { messages: [{ id: 'n', threadId: 'tn', internalDate: NOW, from: 'noreply@example.com', subject: 'sale', listUnsubscribe: '<x>', labels: ['CATEGORY_PROMOTIONS'], body: 'x' }] }; } }) });
  assert.equal(calls, 2); assert.equal(result.counts.noise, 1); assert.equal(result.items.length, 0); assert.equal(state.sources['gmail:kim@orgiast.jp'], old); assert.equal(state.sources['gmail:seisaku-team@orgiast.jp'], NOW);
});

test('confidence 0.7未満は unknown 扱い', () => {
  const config = { routes: { sales: { pc: '011' } } };
  assert.equal(parseRoute('{"route":"sales","confidence":0.8}', config), 'sales');
  assert.equal(parseRoute('{"route":"sales","confidence":0.6}', config), 'unknown');
  assert.equal(parseRoute('{"route":"sales"}', config), 'unknown');
});

test('Discordメッセージはdiscord-existingルートへ、dispatch=falseならグループに追加しない', async () => {
  const state = initialState();
  const item = { kind: 'beeper', source: 'beeper:x', id: 'd1', chatId: 'discord-1', network: 'Discord', title: 'Discord message', sender: 'User', text: 'Hello', time: new Date(NOW).toISOString() };

  // First, check ruleRoute directly
  const route = ruleRoute(item, config, state);
  assert.equal(route, 'discord-existing');

  // Then check routeItems
  const routed = await routeItems([item], { config, state, classify: async () => { throw new Error('should not be called'); } });
  // Should not be in groups because dispatch is false
  assert.equal(Object.keys(routed.groups).length, 0);
  // But should also not be in unknown
  assert.equal(routed.unknown.length, 0);
});

test('古いstateエントリーは14日後に削除', () => {
  const state = initialState();
  const now = Date.now();
  const fourteenDaysAgo = now - 14 * 24 * 60 * 60_000;
  const fifteenDaysAgo = now - 15 * 24 * 60 * 60_000;

  // Add old entries
  state.seen['old-key'] = fourteenDaysAgo - 1000;
  state.seen['new-key'] = now;
  state.unknown.push({ id: 'old-unknown', reportedAt: new Date(fifteenDaysAgo).toISOString() });
  state.unknown.push({ id: 'new-unknown', reportedAt: new Date(now).toISOString() });

  cleanupState(state, now);
  assert.equal(state.seen['old-key'], undefined);
  assert.ok(state.seen['new-key']);
  assert.deepEqual(state.unknown.map(x => x.id), ['new-unknown']);
});

test('設定した自動メールと件名をnoise扱いし自社Fromは除外しない', () => {
  const noiseConfig = { noiseSenders: ['notifications@github\\.com', '@share\\.timescar', '@notice\\.', 'mailer-daemon'], noiseSubjects: ['^Delivery Status Notification', '返却証|お支払いを受領'] };
  assert.equal(isGmailNoise({ from: 'notifications@github.com', subject: 'x' }, noiseConfig), true);
  assert.equal(isGmailNoise({ from: 'inquiry@share.timescar.jp', subject: '返却証' }, noiseConfig), true);
  assert.equal(isGmailNoise({ from: 'credit@notice.alibaba.com', subject: 'お支払いを受領' }, noiseConfig), true);
  assert.equal(isGmailNoise({ from: 'mailer-daemon@example.com', subject: 'Delivery Status Notification' }, noiseConfig), true);
  assert.equal(isGmailNoise({ from: 'seisaku-team@orgiast.jp', subject: 'Delivery Status Notification' }, noiseConfig), false);
});

test('xAI領収書の件名は実configのnoiseSubjectsで除外され、支払い失敗は除外されない', () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  assert.equal(isGmailNoise({ from: 'Grok xAI <receipts+acct_x@stripe.com>', subject: 'Your Grok xAI receipt #1491-6633' }, actual), true);
  assert.equal(isGmailNoise({ from: 'Grok xAI <failed-payments@stripe.com>', subject: 'Your payment to Grok xAI was unsuccessful' }, actual), false);
});

test('dodaの営業・キャンペーンメールはnoise、応募者メールはnoiseにしない', () => {
  const cfg = {};
  assert.equal(isGmailNoise({
    from: '"株式会社ピーアール・デイリー石田" <haruna.ishida@prdaily.jp>',
    subject: '★★★3ヶ月掲載28万円プラン★★★ 【11/27(金）御申込限定！！】',
    body: '業界屈指の知名度を誇る「doda」に 12週間28万円',
    labels: ['CATEGORY_FORUMS'],
  }, cfg), true);
  assert.equal(isGmailNoise({
    from: '"株式会社HOPE　荒川" <honoka.arakawa@p-hope.jp>',
    subject: '1ヶ月換算「約6万円～」で大手求人サイトに1年間掲載する方法：HOPE荒川',
    body: '『doda★1年間掲載プラン』',
    labels: ['CATEGORY_FORUMS'],
  }, cfg), true);
  assert.equal(isGmailNoise({
    from: '"doda法人サポートセンター" <client@doda.jp>',
    subject: '「なぜ通らない？」社内稟議でやりがちな6つのNGとは',
    body: 'パーソルキャリア株式会社 doda法人サポートセンターでございます。',
    labels: [],
  }, cfg), true);
  assert.equal(isGmailNoise({
    from: '"doda" <notify@doda.jp>',
    subject: '応募者からの応募通知（履歴書）',
    body: 'doda経由で応募者の履歴書が届きました。',
    labels: [],
  }, cfg), false);
});

test('件名・チャット名・送信者だけで学会をboothより優先し本文はmatchBody時だけ見る', () => {
  const routingConfig = { routes: { gakkai: {}, booth: {}, learning: {} }, rules: [
    { route: 'gakkai', includes: ['学術集会'] }, { route: 'learning', includes: ['石井塾'], matchBody: true }, { route: 'booth', includes: ['展示'] }
  ] };
  const state = initialState();
  assert.equal(ruleRoute({ kind: 'gmail', mailbox: 'x', threadId: '1', title: '第14回JADEC年次学術集会／企業展示', sender: '医学会', text: '' }, routingConfig, state), 'gakkai');
  assert.equal(ruleRoute({ kind: 'gmail', mailbox: 'x', threadId: '2', title: '雑談', sender: '友人', text: '展示について' }, routingConfig, state), null);
  assert.equal(ruleRoute({ kind: 'gmail', mailbox: 'x', threadId: '3', title: '連絡', sender: '講師', text: '石井塾の日程' }, routingConfig, state), 'learning');
});

test('会社の総会・発表会はgakkaiではなくeventへ振る（2026-12-13 SNT様映像制作の誤配送）', () => {
  const cfg = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url), 'utf8'));
  const state = initialState();
  assert.equal(ruleRoute({ kind: 'beeper', network: 'LINE', chatId: 'c1', threadId: 't1', title: 'SNT様_総会・経営指針発表会向け映像制作', sender: 'nobuu', text: '' }, cfg, state), 'event');
  assert.equal(ruleRoute({ kind: 'gmail', mailbox: 'x', threadId: 't2', title: '第55回日本血管外科学会総会のご案内', sender: '事務局', text: '' }, cfg, state), 'gakkai');
  assert.equal(ruleRoute({ kind: 'gmail', mailbox: 'x', threadId: 't3', title: '第20回日本○○学術総会 企業展示', sender: '事務局', text: '' }, cfg, state), 'gakkai');
});

test('同一threadのルール不一致項目はAI判定を1回だけ呼ぶ', async () => {
  const items = [1, 2].map(id => ({ kind: 'gmail', source: 'gmail:x', id: String(id), mailbox: 'x', threadId: 'same', title: '無題', sender: 'a', text: `本文${id}` }));
  let calls = 0; const routed = await routeItems(items, { config, state: initialState(), classify: async () => { calls++; return '{"route":"sales","confidence":0.9}'; } });
  assert.equal(calls, 1); assert.equal(routed.groups.sales.length, 2);
});

test('AI判定プロンプトに全routeの説明・unknown条件・confidenceを含める', () => {
  const prompt = buildClassifyPrompt({ title: '私用', sender: '友人', text: '食事' }, config);
  for (const [route, value] of Object.entries(config.routes)) assert.match(prompt, new RegExp(`${route}: ${value.description}`));
  assert.match(prompt, /個人・家族・友人・雑談/); assert.match(prompt, /confidence/);
});

test('common.ps1がある時はGB-WriteReport経由でレポートを書き、二重ヘッダーにならない', { skip: process.platform !== 'win32' }, () => {
  const home = temp(), reportDir = path.join(home, 'gb-reports'), offloadDir = path.join(home, 'gb-offload');
  fs.mkdirSync(offloadDir);
  fs.mkdirSync(reportDir);
  const summary = '<!-- inbound-router-summary:start -->\n実行結果\n<!-- inbound-router-summary:end -->';
  fs.writeFileSync(path.join(reportDir, 'latest-inbound-router.md'), summary + '\n\n古いdigest\n');
  // Mock GB-WriteReport: saves Body to received.txt, writes a report file with its own header + Body, outputs the path
  fs.writeFileSync(path.join(offloadDir, 'common.ps1'), `
function GB-WriteReport {
  param($Job,$Body,$Flags,$Status)
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'received.txt'), $Body, (New-Object Text.UTF8Encoding($false)))
  $reportFile = Join-Path $reportDir 'inbound-router-20990101-0000.md'
  "# inbound-router  PC=  x  status=x  要判断=0\`r\`n\`r\`n" + $Body | Out-File -FilePath $reportFile -Encoding utf8
  Copy-Item -LiteralPath $reportFile -Destination (Join-Path $reportDir "latest-$Job.md")
  Write-Output $reportFile
}
`.replace('$reportDir', reportDir.replace(/\\/g, '\\\\')));
  const state = initialState();
  state.unknown.push({ id: 'u', item: { kind: 'gmail', mailbox: 'x', title: '要確認', sender: 'a', time: new Date(NOW).toISOString(), text: 'x' } });
  const result = writeDigest({ state, now: NOW, reportDir });
  assert.ok(result);
  // received.txt should contain sections only (no header line)
  const received = fs.readFileSync(path.join(offloadDir, 'received.txt'), 'utf8');
  assert.match(received, /^## 🚩要判断/);
  assert.doesNotMatch(received, /^# inbound-router /);
  // latest and returned file should have single header with PC and flags
  const latest = fs.readFileSync(path.join(reportDir, 'latest-inbound-router.md'), 'utf8');
  assert.ok(latest.startsWith(summary + '\n\n# inbound-router '));
  const headerLines = latest.split(/\r?\n/).filter(l => l.startsWith('# inbound-router '));
  assert.equal(headerLines.length, 1);
  assert.match(headerLines[0], /PC=/);
  assert.doesNotMatch(headerLines[0], /PC=  /);
  assert.match(headerLines[0], /要判断=1/);
  assert.equal(fs.existsSync(path.join(reportDir, 'summary.md')), false);
});

test('pc-label.txtがBOM+CRLFだけのときフォールバックでos.hostname()を使う', () => {
  const home = temp(), reportDir = path.join(home, 'gb-reports'), offloadDir = path.join(home, 'gb-offload');
  fs.mkdirSync(offloadDir, { recursive: true });
  fs.writeFileSync(path.join(offloadDir, 'pc-label.txt'), '\uFEFF\r\n', 'utf8');
  const state = initialState();
  state.unknown.push({ id: 'u', item: { kind: 'gmail', mailbox: 'x', title: '要確認', sender: 'a', time: new Date(NOW).toISOString(), text: 'x' } });
  const result = writeDigest({ state, now: NOW, reportDir });
  assert.ok(result);
  const latest = fs.readFileSync(path.join(reportDir, 'latest-inbound-router.md'), 'utf8');
  const firstLine = latest.split(/\r?\n/)[0];
  assert.match(firstLine, new RegExp(`PC=${os.hostname()}`));
});

test('common.ps1経由で日本語件名が文字化けせず、latestのヘッダーは1つ', { skip: process.platform !== 'win32' }, () => {
  const home = temp(), reportDir = path.join(home, 'gb-reports'), offloadDir = path.join(home, 'gb-offload');
  fs.mkdirSync(offloadDir, { recursive: true });
  fs.writeFileSync(path.join(offloadDir, 'common.ps1'), `
function GB-WriteReport {
  param($Job,$Body,$Flags,$Status)
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'received.txt'), $Body, (New-Object Text.UTF8Encoding($false)))
  $reportFile = Join-Path $reportDir 'inbound-router-20990101-0000.md'
  "# inbound-router  PC=  x  status=x  要判断=0\`r\`n\`r\`n" + $Body | Out-File -FilePath $reportFile -Encoding utf8
  Write-Output $reportFile
}
`.replace('$reportDir', reportDir.replace(/\\/g, '\\\\')));
  const state = initialState();
  state.unknown.push({ id: 'u', item: { kind: 'gmail', mailbox: 'x', title: 'テスト件名です', sender: 'a', time: new Date(NOW).toISOString(), text: '本文です' } });
  const result = writeDigest({ state, now: NOW, reportDir });
  assert.ok(result);
  // (a) received.txt: sections only, no header, Japanese preserved
  const received = fs.readFileSync(path.join(offloadDir, 'received.txt'), 'utf8');
  assert.match(received, /^## 🚩要判断/);
  assert.match(received, /テスト件名です/);
  assert.doesNotMatch(received, /^# inbound-router /);
  // (b) latest and returned file: single header, PC non-empty, flags correct, Japanese preserved
  const latest = fs.readFileSync(path.join(reportDir, 'latest-inbound-router.md'), 'utf8');
  const headerLines = latest.split(/\r?\n/).filter(l => l.startsWith('# inbound-router '));
  assert.equal(headerLines.length, 1);
  assert.match(headerLines[0], /PC=/);
  assert.doesNotMatch(headerLines[0], /PC=  /);
  assert.match(headerLines[0], /要判断=1/);
  assert.match(latest, /テスト件名です/);
  const returned = fs.readFileSync(result, 'utf8');
  assert.equal(returned, latest);
});

test('停止PCの26件を000へ2分割で渡し、deliveredを再送しない', async () => {
  const opts = { ...options(temp()), dryRun: false, config: { ...config, dispatchMethod: undefined } };
  const messages = Array.from({ length: 26 }, (_, i) => ({
    id: `mail-${i}`, threadId: `thread-${i}`, internalDate: NOW,
    from: 'client@example.com', subject: '見積', body: 'あ'.repeat(401),
  }));
  let order = '指示ID: 20261122-existing\n';
  const uploads = [];
  const deps = baseDeps({
    searchGmail: async ({ user, skipId }) => ({ messages: user === 'kim@orgiast.jp' ? messages.filter(m => !skipId(m.id)) : [] }),
    classify: async () => '{"route":"sales","confidence":0.9}',
    sendFleet: async () => assert.fail('unexpected fleet send'),
    statusFleet: async () => assert.fail('unexpected fleet status'),
    getDriveToken: async () => 'token',
    driveApi: async (_token, raw, init = {}) => {
      const url = new URL(raw);
      const query = url.searchParams.get('q');
      if (query?.includes('latest-order-poll-011.md')) {
        return Response.json({ files: [{ modifiedTime: new Date(NOW - 181 * 60_000).toISOString() }] });
      }
      if (query?.includes('order-000.md')) return Response.json({ files: [{ id: 'order-file' }] });
      assert.match(url.pathname, /\/order-file$/);
      if (init.method === 'PATCH') {
        order = init.body;
        uploads.push(order);
      }
      return new Response(order);
    },
  });

  const first = await run(opts, deps);
  assert.deepEqual(first.failures, []);
  assert.equal(uploads.length, 2);
  const { dispatches } = JSON.parse(fs.readFileSync(opts.stateFile, 'utf8'));
  assert.deepEqual(dispatches.map(d => d.items.length), [25, 1]);
  assert.equal(new Set(dispatches.map(d => d.id)).size, 2);
  for (const d of dispatches) {
    assert.match(d.id, /^20261123-1510-000-inbound-sales-[a-f0-9]{6}$/);
    assert.deepEqual([d.pc, d.intendedPc, d.status, d.method, d.fileId], ['000', '011', 'delivered', 'order', 'order-file']);
  }
  assert.match(order, /担当PC 011 のポーラー停止のため 000 で代行。011 復旧後は 011 に引き継ぐ/);
  assert.match(order, /summary-000\.md/);
  assert.ok(order.includes('あ'.repeat(400)));
  assert.ok(!order.includes('あ'.repeat(401)));
  const second = await run({ ...opts, now: NOW + 2 * 3600_000 }, deps);
  assert.deepEqual(second.failures, []);
  assert.equal(second.dispatches, 0);
  assert.equal(uploads.length, 2);
});

const redispatchItem = id => ({ kind: 'beeper', source: 'beeper:chat', chatId: 'chat', id, text: '' });
const oldDispatch = (id, status, route, ids, sentAt = NOW - 3600_000) => ({
  id, status, route, sentAt, method: 'fleet-mail', items: ids.map(redispatchItem),
  itemKeys: ids.map(key => `beeper:chat:${key}`),
});

test('再振り分けは範囲・完了・配送済み・停止ルートを確認し、項目を一度だけ送る', async () => {
  const opts = { ...options(temp()), redispatchAbandoned: true, config: { ...config, orderChunkSize: 1 } };
  const state = initialState();
  state.dispatches.push(
    oldDispatch('first', 'abandoned', 'sales', ['a', 'b', 'done']),
    oldDispatch('second', 'abandoned', 'sales', ['b', 'delivered']),
    oldDispatch('done', 'done', 'learning', ['done']),
    oldDispatch('delivered', 'delivered', 'learning', ['delivered']),
    oldDispatch('old', 'abandoned', 'sales', ['old'], NOW - 8 * 86400_000),
    oldDispatch('disabled', 'abandoned', 'discord-existing', ['disabled']),
  );
  fs.mkdirSync(path.dirname(opts.stateFile), { recursive: true });
  fs.writeFileSync(opts.stateFile, JSON.stringify(state));
  const sentItems = [];
  const deps = {
    getAccounts: () => assert.fail('unexpected collection'),
    getDriveToken: () => assert.fail('unexpected authentication'),
    sendOrder: async ({ body }) => {
      sentItems.push(...body.map(i => i.id));
      return { id: `order-${sentItems.length}`, method: 'order', pc: '000', intendedPc: '011' };
    },
  };
  const dry = await run(opts, deps);
  assert.deepEqual(dry.routes.sales, {
    abandonedDispatches: 2, uniqueItems: 2, excludedDone: 2, sent: 0, orderIds: [], targetPc: '011',
  });
  assert.deepEqual(JSON.parse(fs.readFileSync(opts.stateFile, 'utf8')), state);
  const result = await run({ ...opts, dryRun: false }, deps);
  assert.deepEqual(sentItems, ['a', 'b']);
  assert.deepEqual(result.routes.sales.orderIds, ['order-1', 'order-2']);
  assert.equal(result.routes.sales.targetPc, '000');
  const saved = JSON.parse(fs.readFileSync(opts.stateFile, 'utf8'));
  assert.deepEqual(saved.dispatches.slice(0, 2).map(d => [d.status, d.redispatchedAs]), [
    ['redispatched', ['order-1', 'order-2']], ['redispatched', ['order-2']],
  ]);
  assert.ok(saved.dispatches.slice(-2).every(d => d.status === 'delivered' && d.method === 'order'));
  const second = await run({ ...opts, dryRun: false }, deps);
  assert.equal(second.totals.sent, 0);
  assert.deepEqual(sentItems, ['a', 'b']);
});

test('再振り分けの一部が失敗しても他ルートを送り、次回は未配送分だけを送る', async () => {
  const opts = { ...options(temp()), redispatchAbandoned: true, dryRun: false, config: { ...config, orderChunkSize: 1 } };
  const state = initialState();
  state.dispatches.push(
    oldDispatch('sales', 'abandoned', 'sales', ['a', 'b']),
    oldDispatch('learning', 'abandoned', 'learning', ['c']),
  );
  fs.mkdirSync(path.dirname(opts.stateFile), { recursive: true });
  fs.writeFileSync(opts.stateFile, JSON.stringify(state));
  let fail = true;
  const deps = {
    sendOrder: async ({ body: [item] }) => {
      if (item.id === 'b' && fail) throw new Error('upload_failed');
      return { id: `order-${item.id}`, method: 'order' };
    },
  };
  const first = await run(opts, deps);
  assert.equal(first.status, 'partial');
  assert.deepEqual(first.failures, [{ source: 'redispatch:sales', code: 'upload_failed' }]);
  assert.deepEqual(first.totals.orderIds, ['order-a', 'order-c']);
  fail = false;
  const second = await run(opts, deps);
  assert.deepEqual(second.totals.orderIds, ['order-b']);
  const saved = JSON.parse(fs.readFileSync(opts.stateFile, 'utf8'));
  assert.deepEqual(saved.dispatches[0].redispatchedAs, ['order-a', 'order-b']);
  assert.equal(saved.dispatches[0].status, 'redispatched');
});

test('他人のREACTIONメッセージはitemsとreadから除外される', async () => {
  const state = initialState();
  const result = await collectNew({ state, config, since: NOW - 3600_000, until: NOW, deps: baseDeps({
    getAccounts: async () => [{ accountID: 'h', network: 'Messenger' }],
    listChats: async () => ({ items: [{ id: 'h', accountID: 'h', network: 'Messenger', lastActivity: new Date(NOW).toISOString() }], hasMore: false }),
    listMessages: async () => ({ items: [{ id: 'r1', type: 'REACTION', isSender: false, timestamp: new Date(NOW).toISOString(), text: '👍' }], hasMore: false }),
  }) });
  assert.equal(result.items.length, 0);
  assert.equal(result.read.length, 0);
});

test('他人のTEXTメッセージは今までどおりitemsに入る', async () => {
  const state = initialState();
  const result = await collectNew({ state, config, since: NOW - 3600_000, until: NOW, deps: baseDeps({
    getAccounts: async () => [{ accountID: 'h', network: 'Messenger' }],
    listChats: async () => ({ items: [{ id: 'h', accountID: 'h', network: 'Messenger', lastActivity: new Date(NOW).toISOString() }], hasMore: false }),
    listMessages: async () => ({ items: [{ id: 't1', type: 'TEXT', isSender: false, timestamp: new Date(NOW).toISOString(), text: 'こんにちは' }], hasMore: false }),
  }) });
  assert.equal(result.items.length, 1);
});

test('本文が空のIMAGEメッセージは今までどおりitemsに入る', async () => {
  const state = initialState();
  const result = await collectNew({ state, config, since: NOW - 3600_000, until: NOW, deps: baseDeps({
    getAccounts: async () => [{ accountID: 'h', network: 'Messenger' }],
    listChats: async () => ({ items: [{ id: 'h', accountID: 'h', network: 'Messenger', lastActivity: new Date(NOW).toISOString() }], hasMore: false }),
    listMessages: async () => ({ items: [{ id: 'i1', type: 'IMAGE', isSender: false, timestamp: new Date(NOW).toISOString(), text: '' }], hasMore: false }),
  }) });
  assert.equal(result.items.length, 1);
});

const entrances = ['beeper', 'gmail:kim@orgiast.jp', 'gmail:seisaku-team@orgiast.jp'];
const jstDate = '2026-11-23';
const message = (id, text, time = NOW, extra = {}) => ({
  id, text, timestamp: new Date(time).toISOString(), senderName: 'Client', ...extra,
});
const inboxMessage = (id, internalDate = NOW, extra = {}) => ({
  id, internalDate, threadId: id, from: 'client@example.com', subject: '石井塾', body: '日程の相談', ...extra,
});
const testOrderConfig = { ...config, dispatchMethod: 'order' };

for (const source of entrances) {
  for (const mode of ['on', 'shadow', 'off']) {
    test(`${source} ${mode} の読み取り・注文・シャドーログ`, async () => {
      const home = temp();
      const opts = { ...options(home), dryRun: false, sinceMinutes: 120, config: {
        ...testOrderConfig, sources: Object.fromEntries(entrances.map(key => [key, { mode: key === source ? mode : 'off' }])),
      } };
      const reads = [], sends = [];
      const result = await run(opts, baseDeps({
        getAccounts: async () => { reads.push('beeper'); return []; },
        listChats: async () => ({ items: [{ id: 'chat', title: '石井塾', lastActivity: NOW }] }),
        listMessages: async () => ({ items: [message('1', '予定の相談')] }),
        searchGmail: async ({ user }) => { reads.push(`gmail:${user}`); return { messages: [inboxMessage('1')] }; },
        sendOrder: async payload => { sends.push(payload); return { id: 'order-1', method: 'order' }; },
      }));
      assert.deepEqual(result.failures, []);
      assert.deepEqual(reads, mode === 'off' ? [] : [source]);
      assert.equal(sends.length, mode === 'on' ? 1 : 0);
      const state = JSON.parse(fs.readFileSync(opts.stateFile, 'utf8'));
      assert.deepEqual(state.sources, mode === 'off' ? {} : { [source]: NOW });
      const shadowFile = path.join(path.dirname(opts.stateFile), 'shadow-log', jstDate + '.jsonl');
      assert.equal(fs.existsSync(shadowFile), mode === 'shadow');
      if (mode === 'shadow') {
        const row = JSON.parse(fs.readFileSync(shadowFile, 'utf8'));
        assert.equal(row.source, source);
        assert.equal(row.route, 'learning');
        assert.equal(row.exclusionCategory, null);
        assert.deepEqual(row.caseRoute, { status: 'none' });
      }
    });
  }
}

test('Gmailのシャドーログは社員メールの除外結果と宛先区分を記録する', async () => {
  const home = temp();
  const source = entrances[1];
  const opts = { ...options(home), dryRun: false, config: {
    ...testOrderConfig, sources: { [source]: { mode: 'shadow' } },
    selfSenders: ['@orgiast\\.jp$', '@example\\.net$'],
  } };
  const staff = 'shirakawa.e@orgiast.jp';
  const messages = [
    inboxMessage('internal', NOW, { from: staff, to: 'kim@orgiast.jp', cc: 'colleague@example.net' }),
    inboxMessage('customer', NOW, { from: staff, to: 'x@example.co.jp', cc: 'seisaku-team@orgiast.jp' }),
    inboxMessage('external-cc', NOW, { from: staff, to: 'kim@orgiast.jp', cc: 'x@example.co.jp' }),
    inboxMessage('shared', NOW, { from: 'seisaku-team@orgiast.jp' }),
    inboxMessage('unknown', NOW, { from: staff }),
  ];
  const result = await run(opts, baseDeps({
    searchGmail: async () => ({ messages }),
    sendOrder: async () => assert.fail('shadow sent an order'),
  }));
  assert.deepEqual(result.failures, []);
  const log = fs.readFileSync(path.join(path.dirname(opts.stateFile), 'shadow-log', jstDate + '.jsonl'), 'utf8');
  const rows = log.trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(row => [row.exclusionCategory, row.recipients, row.route]), [
    [null, 'internal', 'learning'],
    ['self-sent', 'external', null],
    ['self-sent', 'external', null],
    ['self-sent', 'unknown', null],
    [null, 'unknown', 'learning'],
  ]);
  assert.doesNotMatch(log, /x@example\.co\.jp|colleague@example\.net/);
  assert.ok(rows.every(row => !('to' in row) && !('cc' in row)));
});

test('sourcesを省略すると既定の3入口がonになる', async () => {
  const reads = [];
  const result = await collectNew({ state: initialState(), config, since: NOW - 60_000, until: NOW, deps: baseDeps({
    getAccounts: async () => { reads.push('beeper'); return []; },
    searchGmail: async ({ user }) => { reads.push(`gmail:${user}`); return { messages: [] }; },
  }) });
  assert.deepEqual(result.failures, []);
  assert.deepEqual(reads, entrances);
});

test('読み取り失敗と不正なmodeを先頭の1枚で更新し既存の本文を保持する', async () => {
  const home = temp();
  const reportDir = path.join(home, 'gb-reports');
  const offload = path.join(home, 'gb-offload');
  fs.mkdirSync(offload);
  fs.writeFileSync(path.join(offload, 'pc-label.txt'), '000');
  fs.mkdirSync(reportDir);
  const file = path.join(reportDir, 'latest-inbound-router.md');
  const existing = '# inbound-router  PC=000\r\n\r\n## 🚩要判断\r\n\r\n保持する行\r\n';
  fs.writeFileSync(file, existing);
  const opts = { ...options(home), dryRun: false, config: {
    ...testOrderConfig, sources: { beeper: { mode: 'on' }, [entrances[1]]: { mode: 'invalid' } },
  } };
  const deps = baseDeps({
    getAccounts: async () => { throw Object.assign(new Error('down'), { code: 'DOWN' }); },
    searchGmail: async () => assert.fail('invalid source was read'),
  });
  for (const now of [NOW, NOW + 1000]) {
    const report = await run({ ...opts, now }, deps);
    assert.deepEqual(report.failures, [
      { source: entrances[1], code: 'invalid_source_mode' }, { source: 'beeper', code: 'DOWN' },
    ]);
    const summary = fs.readFileSync(file, 'utf8');
    assert.ok(summary.startsWith('<!-- inbound-router-summary:start -->'));
    assert.match(summary, /結果: 失敗/);
    assert.match(summary, /beeper \(DOWN\)/);
    assert.match(summary, /gmail:kim@orgiast.jp \(invalid_source_mode\)/);
    assert.equal(summary.match(/inbound-router-summary:start/g).length, 1);
    assert.ok(summary.endsWith(existing));
  }
});

test('digestを再生成しても結果ブロックを先頭に1つ保持する', async () => {
  const home = temp();
  const reportDir = path.join(home, 'gb-reports');
  const file = path.join(reportDir, 'latest-inbound-router.md');
  const opts = { home, digestNow: true, config: { ...config, sources: {} } };
  for (const now of [NOW, NOW + 60_000]) {
    const result = await run({ ...opts, now }, baseDeps());
    assert.equal(result.status, 'ok');
    const digest = fs.readFileSync(path.join(reportDir, result.digestFile), 'utf8');
    assert.match(digest, /^# inbound-router /);
    const latest = fs.readFileSync(file, 'utf8');
    assert.match(latest, /^<!-- inbound-router-summary:start -->\n/);
    assert.equal(latest.match(/inbound-router-summary:start/g).length, 1);
    assert.ok(latest.endsWith('<!-- inbound-router-summary:end -->\n\n' + digest));
  }
  const block = fs.readFileSync(file, 'utf8').split('\n\n# inbound-router ')[0];
  assert.ok(writeDigest({ state: initialState(), now: NOW + 120_000, reportDir, force: true }));
  assert.ok(fs.readFileSync(file, 'utf8').startsWith(block + '\n\n# inbound-router '));
});

test('summaryFileで結果の書き込み先を上書きする', async () => {
  const home = temp();
  const result = await run({ home, now: NOW, seat: 'fuwa', config: {
    ...config, sources: {}, summaryFile: 'custom/result.md',
  } }, baseDeps());
  assert.equal(result.status, 'ok');
  const reportDir = path.join(home, 'gb-reports');
  assert.match(fs.readFileSync(path.join(reportDir, 'custom', 'result.md'), 'utf8'), /^<!-- inbound-router-summary:start -->/);
  assert.equal(fs.existsSync(path.join(reportDir, 'latest-inbound-router-fuwa.md')), false);
});

test('Beeperの後続自社発言と直前の本文付き重複を除外し、単独の画像は送る', async () => {
  const home = temp();
  const sent = [];
  const opts = { ...options(home), dryRun: false, config: {
    ...testOrderConfig, sources: { beeper: { mode: 'on' } },
  } };
  const result = await run(opts, baseDeps({
    listChats: async () => ({ items: ['chat', 'other'].map(id => ({ id, title: '石井塾', lastActivity: NOW })) }),
    listMessages: async chatId => ({ items: chatId === 'chat' ? [
      message('duplicate-image', '[画像]', NOW - 10_000),
      message('new-text', '次のご依頼', NOW - 40_000),
      message('old-text', '以前のご依頼', NOW - 120_000),
      message('self-reply', '回答しました', NOW - 90_000, { isSender: true }),
    ] : [message('standalone-image', '（スタンプ）')] }),
    sendOrder: async payload => { sent.push(...payload.body); return { id: 'order-1', method: 'order' }; },
  }));
  assert.deepEqual(result.failures, []);
  assert.deepEqual(sent.map(item => item.id), ['new-text', 'standalone-image']);
  const state = JSON.parse(fs.readFileSync(opts.stateFile, 'utf8'));
  assert.deepEqual(state.excluded.daily[jstDate], {
    'self-sent': 1, handled: 1, notification: 0, 'sticker-image-empty': 1, 'duplicate-mailbox': 0,
  });
  assert.deepEqual(state.excluded.recent.map(x => x.category), ['handled', 'self-sent', 'sticker-image-empty']);
});

test('GmailのSENTを後続返信として同じ箱の同じthreadIdにだけ適用する', async () => {
  const state = initialState();
  const result = await collectNew({ state, config, since: NOW - 120_000, until: NOW, deps: baseDeps({
    searchGmail: async ({ user, query, pageToken }) => {
      assert.doesNotMatch(query, /-in:sent/);
      if (user !== 'kim@orgiast.jp') return { messages: [inboxMessage('b', NOW - 60_000, { threadId: 'thread-a' })] };
      if (pageToken) return { messages: [inboxMessage('sent', NOW, { threadId: 'thread-a', labels: ['SENT'] })] };
      return {
        messages: [
          inboxMessage('a', NOW - 60_000, { threadId: 'thread-a' }),
          inboxMessage('still-new', NOW, { threadId: 'thread-a' }),
        ],
        nextPageToken: 'next',
      };
    },
  }) });
  assert.deepEqual(result.items.map(item => item.id), ['still-new', 'b']);
  assert.deepEqual(state.excluded.recent.map(x => x.category), ['handled', 'self-sent']);
});

test('case-routeの確定担当をルールより優先し、複数候補を従来ルートに添える', async () => {
  const home = temp();
  const dir = path.join(home, '.claude', 'case-route');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify([
    { id: 'C0042', name: '展示会案件', pc: '014', session: 'booth-session' },
    { id: 'C0043', name: '別の案件', pc: '018' },
  ]));
  const sent = [];
  const result = await run({ ...options(home), dryRun: false, config: testOrderConfig }, baseDeps({
    searchGmail: async ({ user }) => ({ messages: user === 'kim@orgiast.jp' ? [
      inboxMessage('unique', NOW, { body: 'C0042の打ち合わせ' }),
      inboxMessage('multiple', NOW, { body: '展示会案件と別の案件' }),
    ] : [] }),
    sendOrder: async payload => { sent.push(payload); return { id: payload.route, method: 'order' }; },
  }));
  assert.deepEqual(result.failures, []);
  assert.deepEqual(sent.map(x => [x.route, x.routeConfig.pc, x.routeConfig.session]), [
    ['case-C0042', '014', 'booth-session'], ['learning', '000', 'session-1'],
  ]);
  assert.deepEqual(sent[1].body[0].caseCandidates, ['C0042', 'C0043']);
});

test('fuwaの上書き設定・個別state・shadowログを使い、000は旧stateを引き継ぐ', async () => {
  const home = temp();
  const configDir = path.join(home, 'config');
  const stateDir = path.join(home, '.claude', 'inbound-router');
  const offload = path.join(home, 'gb-offload');
  fs.mkdirSync(offload);
  fs.writeFileSync(path.join(offload, 'pc-label.txt'), '000');
  fs.mkdirSync(configDir);
  fs.mkdirSync(stateDir, { recursive: true });
  const legacy = path.join(stateDir, 'state.json');
  const old = initialState();
  old.sources.beeper = NOW - 600_000;
  fs.writeFileSync(legacy, JSON.stringify(old));
  fs.writeFileSync(path.join(configDir, 'inbound-router.json'), JSON.stringify({
    ...testOrderConfig, sources: { beeper: { mode: 'on' }, [entrances[1]]: { mode: 'off' } },
    caseRoute: { catalogFile: 'config/missing-catalog.json', contactsFile: 'config/contacts.json' },
  }));
  fs.writeFileSync(path.join(configDir, 'inbound-router.fuwa.json'), JSON.stringify({
    sources: { beeper: { mode: 'shadow' } }, caseRoute: { catalogFile: 'config/fuwa-catalog.json' },
  }));
  fs.writeFileSync(path.join(configDir, 'fuwa-catalog.json'), JSON.stringify([{ id: 'C0042', name: '展示会案件', pc: '014' }]));
  const deps = baseDeps({
    searchGmail: async () => assert.fail('off source was read'),
    listChats: async () => ({ items: [{ id: 'chat', title: '石井塾', lastActivity: NOW }] }),
    listMessages: async () => ({ items: [message('1', 'C0042')] }),
    sendOrder: async () => ({ id: 'order-1', method: 'order' }),
  });
  const common = { home, root: home, now: NOW };
  const reportDir = path.join(home, 'gb-reports');
  const defaultReport = path.join(reportDir, 'latest-inbound-router.md');
  fs.mkdirSync(reportDir);
  fs.writeFileSync(defaultReport, 'default report');
  const vm = await run({ ...common, seat: 'fuwa', digestNow: true }, deps);
  assert.deepEqual(vm.failures, []);
  assert.equal(vm.dispatches, 0);
  const vmDir = path.join(stateDir, 'fuwa');
  assert.equal(JSON.parse(fs.readFileSync(path.join(vmDir, 'state.json'), 'utf8')).sources.beeper, NOW);
  assert.ok(vm.digestFile);
  assert.match(fs.readFileSync(path.join(reportDir, 'latest-inbound-router-fuwa.md'), 'utf8'), /^<!-- inbound-router-summary:start -->/);
  assert.equal(fs.readFileSync(defaultReport, 'utf8'), 'default report');
  const row = JSON.parse(fs.readFileSync(path.join(vmDir, 'shadow-log', jstDate + '.jsonl'), 'utf8'));
  assert.equal(row.caseRoute.caseId, 'C0042');
  assert.equal(row.route, 'case-C0042');
  assert.equal(JSON.parse(fs.readFileSync(legacy, 'utf8')).sources.beeper, old.sources.beeper);
  const original = await run({ ...common, seat: '000' }, deps);
  assert.deepEqual(original.failures, []);
  assert.equal(original.dispatches, 1);
  assert.equal(JSON.parse(fs.readFileSync(legacy, 'utf8')).sources.beeper, NOW);
  assert.equal(fs.existsSync(path.join(stateDir, '000')), false);
});

test('000KimPC のラベルは旧 state と既定の結果ファイルを使う', async () => {
  const home = temp();
  const stateRoot = path.join(home, '.claude', 'inbound-router');
  const reportDir = path.join(home, 'gb-reports');
  fs.mkdirSync(stateRoot, { recursive: true });
  fs.mkdirSync(path.join(home, 'gb-offload'));
  fs.mkdirSync(reportDir);
  fs.writeFileSync(path.join(home, 'gb-offload', 'pc-label.txt'), '000KimPC\n');
  const oldReport = path.join(reportDir, 'latest-inbound-router-000KimPC.md');
  fs.writeFileSync(oldReport, 'previous report');
  const oldSeatReport = path.join(reportDir, 'latest-inbound-router-000.md');
  fs.writeFileSync(oldSeatReport, 'previous seat report');
  const legacy = path.join(stateRoot, 'state.json');
  fs.writeFileSync(legacy, JSON.stringify({ ...initialState(), seen: { legacy: NOW } }));

  const result = await run({ home, now: NOW, config: { ...config, sources: {} } }, baseDeps());
  assert.equal(result.status, 'ok');
  assert.equal(JSON.parse(fs.readFileSync(legacy)).seen.legacy, NOW);
  assert.deepEqual(fs.readdirSync(stateRoot), ['state.json']);
  assert.ok(fs.existsSync(path.join(reportDir, 'latest-inbound-router.md')));
  assert.equal(fs.readFileSync(oldSeatReport, 'utf8'), 'previous seat report');
  assert.equal(fs.readFileSync(oldReport, 'utf8'), 'previous report');
});

test('旧 state にラベル付き state を統合しアーカイブする', async () => {
  const home = temp();
  const stateRoot = path.join(home, '.claude', 'inbound-router');
  const incomingDir = path.join(stateRoot, '000KimPC');
  const source = path.join(incomingDir, 'state.json');
  const legacy = path.join(stateRoot, 'state.json');
  fs.mkdirSync(incomingDir, { recursive: true });
  fs.writeFileSync(legacy, JSON.stringify({
    ...initialState(),
    lastDeliveredText: { a: NOW, b: NOW - 1 },
    mailIds: { x: { mailbox: 'kim', at: NOW - 1 } },
    seen: { a: NOW - 1, both: NOW - 2, newerLegacy: NOW },
    sources: { beeper: NOW - 100, 'gmail:kim@orgiast.jp': NOW - 20 },
    threadRoutes: { both: 'learning' },
    dispatches: [{ id: 'both', status: 'done' }],
    unknown: [{ id: 'both', reportedAt: new Date(NOW).toISOString() }],
    digests: { '2026-11-23-15': NOW },
    excluded: { daily: { [jstDate]: { spam: 2 } }, recent: Array.from({ length: 200 }, (_, i) => ({ itemKey: String(i), category: 'spam' })) },
  }));
  fs.writeFileSync(source, JSON.stringify({
    ...initialState(),
    lastDeliveredText: { a: NOW - 1, b: NOW },
    mailIds: { x: { mailbox: 'team', at: NOW } },
    seen: { b: NOW, both: NOW - 1, newerLegacy: NOW - 1 },
    sources: { beeper: NOW - 50, 'gmail:kim@orgiast.jp': NOW - 30 },
    threadRoutes: { both: 'sales', new: 'sales' },
    dispatches: [{ id: 'both', status: 'abandoned' }, { id: 'new', status: 'done' }],
    unknown: [{ id: 'both' }, { id: 'new' }],
    digests: { '2026-11-23-09': NOW },
    excluded: { daily: { [jstDate]: { spam: 3 } }, recent: [{ itemKey: 'new', category: 'spam' }] },
  }));

  const opts = { home, seat: '000KimPC', now: NOW, config: { ...config, sources: {} } };
  const deps = baseDeps();
  const dry = await run({ ...opts, dryRun: true }, deps);
  assert.equal(dry.status, 'ok');
  assert.equal(dry.mergedSeatState, undefined);
  assert.ok(fs.existsSync(source));
  assert.equal(JSON.parse(fs.readFileSync(legacy)).excluded.daily[jstDate].spam, 2);

  const first = await run(opts, deps);
  assert.equal(first.status, 'ok');
  assert.equal(first.mergedSeatState, source);
  const log = path.join(home, '.claude', 'logs', 'inbound-router.log');
  assert.equal(JSON.parse(fs.readFileSync(log, 'utf8')).mergedSeatState, source);
  assert.deepEqual(fs.readdirSync(incomingDir), ['state.json.merged-202611231510']);
  const merged = JSON.parse(fs.readFileSync(legacy));
  assert.deepEqual(merged.lastDeliveredText, { a: NOW, b: NOW });
  assert.deepEqual(merged.mailIds, { x: { mailbox: 'team', at: NOW } });
  assert.deepEqual(merged.seen, { a: NOW - 1, both: NOW - 1, newerLegacy: NOW, b: NOW });
  assert.deepEqual(merged.sources, { beeper: NOW - 50, 'gmail:kim@orgiast.jp': NOW - 20 });
  assert.deepEqual(merged.threadRoutes, { both: 'learning', new: 'sales' });
  assert.deepEqual(merged.dispatches, [{ id: 'both', status: 'done' }, { id: 'new', status: 'done' }]);
  assert.deepEqual(merged.unknown, [{ id: 'both', reportedAt: new Date(NOW).toISOString() }, { id: 'new' }]);
  assert.deepEqual(merged.digests, { '2026-11-23-09': NOW, '2026-11-23-15': NOW });
  assert.equal(merged.excluded.daily[jstDate].spam, 5);
  assert.equal(merged.excluded.recent.length, 200);
  assert.equal(merged.excluded.recent[0].itemKey, '1');
  assert.equal(merged.excluded.recent.at(-1).itemKey, 'new');

  const second = await run(opts, deps);
  assert.equal(second.status, 'ok');
  assert.equal(second.mergedSeatState, undefined);
  assert.deepEqual(JSON.parse(fs.readFileSync(legacy)), merged);
});

test('INBOUND_ROUTER_SEAT の 014DELL は 014 の state と結果ファイルを使う', async t => {
  const home = temp();
  const previous = process.env.INBOUND_ROUTER_SEAT;
  t.after(() => {
    if (previous === undefined) delete process.env.INBOUND_ROUTER_SEAT;
    else process.env.INBOUND_ROUTER_SEAT = previous;
  });
  process.env.INBOUND_ROUTER_SEAT = '014DELL';
  const result = await run({ home, now: NOW, config: { ...config, sources: {} } }, baseDeps());
  assert.equal(result.status, 'ok');
  assert.ok(fs.existsSync(path.join(home, '.claude', 'inbound-router', '014', 'state.json')));
  assert.ok(fs.existsSync(path.join(home, 'gb-reports', 'latest-inbound-router-014.md')));
});

test('DRAFT ラベルのメッセージは自社送信元でも noise として除外する', () => {
  const cfg = {};
  // DRAFT + selfSenders → true (noise)
  assert.equal(isGmailNoise({ from: 'seisaku-team@orgiast.jp', subject: '下書き', labels: ['DRAFT'] }, cfg), true);
  assert.equal(isGmailNoise({ from: 'kim@orgiast.jp', subject: '案内', labels: ['DRAFT'] }, cfg), true);
  // DRAFT + 自社ドメイン別アドレス → true
  assert.equal(isGmailNoise({ from: 'assing@orgiast.jp', subject: 'ご案内', labels: ['DRAFT'] }, cfg), true);
  // DRAFT + 外部送信元 → true（下書きは受信ではない）
  assert.equal(isGmailNoise({ from: 'client@example.com', subject: '見積', labels: ['DRAFT'] }, cfg), true);
});

test('DRAFT 除外は SENT / INBOX の既存挙動を変えない', () => {
  const cfg = {};
  // SENT + selfSenders → false（従来どおり、自社送信は noise にしない）
  assert.equal(isGmailNoise({ from: 'seisaku-team@orgiast.jp', subject: '送信済み', labels: ['SENT'] }, cfg), false);
  assert.equal(isGmailNoise({ from: 'kim@orgiast.jp', subject: '返信', labels: ['SENT'] }, cfg), false);
  // INBOX + 外部 → false（通常の受信、noise 判定は他の条件による）
  assert.equal(isGmailNoise({ from: 'client@example.com', subject: '打ち合わせ', labels: ['INBOX'] }, cfg), false);
  // DRAFT 以外のラベルで selfSenders → false
  assert.equal(isGmailNoise({ from: 'seisaku-team@orgiast.jp', subject: '連絡', labels: ['IMPORTANT'] }, cfg), false);
  assert.equal(isGmailNoise({ from: 'kim@orgiast.jp', subject: '連絡', labels: ['UNREAD', 'CATEGORY_FORUMS'] }, cfg), false);
});

test('DRAFT は他の noise 条件より優先される（自社送信元かつ CATEGORY_PROMOTIONS でも DRAFT が勝つ）', () => {
  const cfg = {};
  // DRAFT 判定は selfSenders より前にあるので、自社送信元でも noise になる
  assert.equal(isGmailNoise({ from: 'kim@orgiast.jp', subject: '下書き', labels: ['DRAFT', 'CATEGORY_PROMOTIONS'] }, cfg), true);
  assert.equal(isGmailNoise({ from: 'seisaku-team@orgiast.jp', subject: '案内', labels: ['DRAFT', 'IMPORTANT'] }, cfg), true);
});

test('classify は glm を呼ばず設定順にモデルを固定し、全停止時は llm_failed', t => {
  const home = temp();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, 'tools'));
  fs.writeFileSync(path.join(home, 'tools', 'llm-ask.mjs'), `
    import fs from 'node:fs';
    fs.appendFileSync(new URL('../calls', import.meta.url), JSON.stringify(process.argv.slice(2, 8)) + '\\n');
    if (process.argv[3] !== 'groq') process.exit(1);
    console.log('ok');
  `);
  const { classify } = makeRuntimeDeps({ home, root: home });
  assert.equal(classify({ text: '問い合わせ' }, config).trim(), 'ok');
  const calls = () => fs.readFileSync(path.join(home, 'calls'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(calls(), [
    ['--provider', 'deepseek', '--model', 'deepseek/deepseek-v4-flash', '--prefer-provider', '--no-fallback'],
    ['--provider', 'groq', '--model', 'openai/gpt-oss-120b', '--prefer-provider', '--no-fallback'],
  ]);
  fs.writeFileSync(path.join(home, '.claude', 'lane-suspend.json'), JSON.stringify({
    'openrouter/deepseek/deepseek-v4-flash': { status: 'suspended' },
    'groq/openai/gpt-oss-120b': { status: 'suspended' },
  }));
  assert.throws(() => classify({ text: '' }, config), /llm_failed/);
  assert.equal(calls().length, 2);
});

const mailBatch = (state, kim, team, until = NOW) => collectNew({
  state, config, since: NOW - 60000, until, deps: baseDeps({
    searchGmail: async ({ user }) => ({ messages: user.startsWith('kim@') ? kim : team }),
  }),
});
const mailCopy = (id, rfcMessageId, labels = []) => inboxMessage(id, NOW, { rfcMessageId, labels });

test('同じ箱の再送は残し、別の箱の同一IDだけを実行回をまたいで除外する', async () => {
  const state = initialState();
  delete state.mailIds;
  state.excluded.daily[jstDate] = { notification: 1 };
  const first = await mailBatch(state, [mailCopy('a', '<x>')], [mailCopy('b', '<x>')]);
  assert.equal(first.counts.gmail, 1);
  assert.deepEqual([...first.exclusions.values()], ['duplicate-mailbox']);
  assert.equal(state.excluded.daily[jstDate]['duplicate-mailbox'], 1);
  const next = await mailBatch(state, [mailCopy('c', '<x>')], [mailCopy('d', '<x>')], NOW + 1000);
  assert.deepEqual(next.items.map(i => i.id), ['c']);
  assert.deepEqual([...next.exclusions.values()], ['duplicate-mailbox']);
});

test('同文でもID違い・IDなし・片方だけ通知なら別の箱へ配送する', async () => {
  const state = initialState();
  const result = await mailBatch(state,
    [mailCopy('a', '<a>'), mailCopy('b'), mailCopy('c', '<c>', ['CATEGORY_PROMOTIONS'])],
    [mailCopy('d', '<d>'), mailCopy('e'), mailCopy('f', '<c>')]);
  assert.deepEqual(result.items.map(i => i.id), ['a', 'b', 'd', 'e', 'f']);
  assert.deepEqual([...result.exclusions.values()], ['notification']);
  assert.deepEqual(Object.keys(state.mailIds), ['<a>', '<d>', '<c>']);
});

test('別の実行回でも同じ人の60秒以内の画像だけを除外する', async () => {
  const opts = { ...options(temp()), dryRun: false, config: {
    ...testOrderConfig, sources: { beeper: { mode: 'on' } },
  } };
  const sent = [];
  const batch = (now, items) => run({ ...opts, now }, baseDeps({
    listChats: async () => ({ items: [{ id: 'chat', title: '石井塾', lastActivity: now }] }),
    listMessages: async () => ({ items }),
    sendOrder: async payload => { sent.push(...payload.body); return { id: 'order-' + now, method: 'order' }; },
  }));
  await batch(NOW, [message('text', 'お願いします')]);
  await batch(NOW + 62000, [
    message('image', '[画像]', NOW + 48000),
    message('other', '[画像]', NOW + 49000, { senderName: 'Other' }),
    message('late', '[画像]', NOW + 61000),
  ]);
  assert.deepEqual(sent.map(i => i.id), ['text', 'other', 'late']);
  assert.equal(JSON.parse(fs.readFileSync(opts.stateFile)).excluded.daily[jstDate]['sticker-image-empty'], 1);
});

test('古いstateと保持期限の境界', () => {
  const state = initialState();
  delete state.lastDeliveredText;
  delete state.mailIds;
  cleanupState(state, NOW);
  state.lastDeliveredText = { old: NOW - 3600001, keep: NOW - 3600000 };
  state.mailIds = { old: { at: NOW - 14 * 86400000 - 1 }, keep: { at: NOW - 14 * 86400000 } };
  cleanupState(state, NOW);
  assert.deepEqual(Object.keys(state.lastDeliveredText), ['keep']);
  assert.deepEqual(Object.keys(state.mailIds), ['keep']);
});

test('MakeLeapsの郵送レポートとDiscordの通話通知だけを除外する', async () => {
  const actual = JSON.parse(fs.readFileSync(new URL('../config/inbound-router.json', import.meta.url)));
  const from = 'notice@makeleaps.com';
  assert.equal(isGmailNoise({ from, subject: '郵送ポイントの利用状況レポート' }, actual), true);
  assert.equal(isGmailNoise({ from, subject: '請求書が届きました' }, actual), false);
  const call = '(X started a call. Use the Discord app to answer.)';
  const result = await collectNew({ state: initialState(), config, since: NOW - 60000, until: NOW, deps: baseDeps({
    listChats: async () => ({ items: [{ id: 'chat', lastActivity: NOW }] }),
    listMessages: async () => ({ items: [message('call', call), message('text', '資料送りました ' + call), message('after', call + ' 確認願います')] }),
  }) });
  assert.deepEqual(result.items.map(i => i.id), ['text', 'after']);
  assert.deepEqual([...result.exclusions.values()], ['notification']);
});

test('shadowで先に読んだ同じメールも本配送を止めない', async () => {
  const state = initialState();
  const sources = { 'gmail:kim@orgiast.jp': { mode: 'shadow' }, 'gmail:seisaku-team@orgiast.jp': { mode: 'on' } };
  const result = await collectNew({ state, config: { ...config, sources }, since: NOW - 60000, until: NOW,
    deps: baseDeps({ searchGmail: async ({ user }) => ({ messages: [mailCopy(user, '<x>')] }) }),
  });
  assert.equal(result.counts.gmail, 2);
  assert.equal(state.mailIds['<x>'].mailbox, 'seisaku-team@orgiast.jp');
});
