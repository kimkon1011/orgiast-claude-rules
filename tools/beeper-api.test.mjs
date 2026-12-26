import './test-fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import { readSendHeader } from './lib/beeper-headers.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { BeeperApiError, getBeeperToken, beeperFetch, getAccounts, listChats, listMessages, sendMessage } from './beeper-api.mjs';
import { writePreSendPass } from './lib/pre-send-marker.mjs';

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'beeper-api-test-'));
}

function startMockServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

const MOCK_ACCOUNTS = [
  { accountID: 'matrix', network: 'Beeper', bridge: { id: 'matrix' }, user: { id: '@kim:beeper.com', isSelf: true }, status: 'connected' },
  { accountID: 'line', network: 'LINE', bridge: { id: 'line' }, user: { id: '@line_kim:localhost', isSelf: false }, status: 'connected' },
  { accountID: 'discordgo', network: 'Discord', bridge: { id: 'discordgo' }, user: { id: '@discord_kim:localhost', isSelf: false }, status: 'connected' },
];

const MOCK_CHATS = {
  items: [
    { id: '!line_1:localhost', accountID: 'line', network: 'LINE', type: 'single', lastActivity: new Date().toISOString(), unreadCount: 1, isMuted: false, isArchived: false, isLowPriority: false, isReadOnly: false },
    { id: '!line_2:localhost', accountID: 'line', network: 'LINE', type: 'single', lastActivity: new Date().toISOString(), unreadCount: 0, isMuted: true, isArchived: false, isLowPriority: false, isReadOnly: false },
  ],
  hasMore: false,
  oldestCursor: null,
  newestCursor: null,
};

const MOCK_MESSAGES = {
  items: [
    { id: '101', chatID: '!line_1:localhost', accountID: 'line', senderID: '@other:localhost', senderName: '相手A', timestamp: new Date(Date.now() - 3600000).toISOString(), type: 'TEXT', text: 'よろしくお願いします', isSender: false },
    { id: '102', chatID: '!line_1:localhost', accountID: 'line', senderID: '@kim:localhost', senderName: 'Kim', timestamp: new Date(Date.now() - 1800000).toISOString(), type: 'TEXT', text: 'こちらこそ', isSender: true },
  ],
  hasMore: false,
  oldestCursor: null,
  newestCursor: null,
};

test('1. トークン: 環境変数 BEEPER_ACCESS_TOKEN から取得', async t => {
  const token = 'env-token-test';
  const result = getBeeperToken({ env: { BEEPER_ACCESS_TOKEN: token } });
  assert.strictEqual(result, token);
});

test('2. トークン: account.db から取得', async t => {
  const dir = createTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbDir = path.join(dir, 'BeeperTexts');
  fs.mkdirSync(dbDir, { recursive: true });
  const db = new DatabaseSync(path.join(dbDir, 'account.db'));
  db.exec('CREATE TABLE account (access_token TEXT)');
  db.prepare('INSERT INTO account (access_token) VALUES (?)').get('db-token-value');
  db.close();
  const result = getBeeperToken({ env: {}, appData: dir });
  assert.strictEqual(result, 'db-token-value');
});

test('3. トークン: どちらもなければ null', async t => {
  const dir = createTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = getBeeperToken({ env: {}, appData: dir });
  assert.strictEqual(result, null);
});

test('4. トークンがログに出ない: BeeperApiError の message に含まれない', async t => {
  // モックサーバーで 401 を返し、エラーメッセージにトークンが含まれないことを確認
  const server = await startMockServer((req, res) => {
    // auth header を読んでみるがエラーには含めない
    const auth = req.headers.authorization || '';
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'unauthorized' }));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  try {
    await beeperFetch('/v1/accounts', {
      env: { BEEPER_API_BASE: `http://127.0.0.1:${port}`, BEEPER_ACCESS_TOKEN: 'super-secret-token' },
    });
    assert.fail('should have thrown');
  } catch (err) {
    assert(err instanceof BeeperApiError);
    assert.equal(err.message.includes('super-secret-token'), false, 'トークンがエラーメッセージに含まれている');
    assert.equal(err.code, 'BEEPER_UNAUTHORIZED');
  }
});

test('5. getAccounts: 正常系', async t => {
  const server = await startMockServer((req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/v1/accounts');
    assert.ok(req.headers.authorization);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(MOCK_ACCOUNTS));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const result = await getAccounts({
    env: { BEEPER_API_BASE: `http://127.0.0.1:${port}`, BEEPER_ACCESS_TOKEN: 'test' },
    fetchImpl: globalThis.fetch,
  });
  assert.equal(result.length, 3);
  assert.equal(result[0].accountID, 'matrix');
});

test('6. listChats: 正常系（クエリパラメータつき）', async t => {
  let queryReceived = '';
  const server = await startMockServer((req, res) => {
    queryReceived = req.url || '';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(MOCK_CHATS));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  await listChats({ limit: 50, accountIDs: ['line'] }, {
    env: { BEEPER_API_BASE: `http://127.0.0.1:${port}`, BEEPER_ACCESS_TOKEN: 'test' },
  });
  assert.ok(queryReceived.includes('limit=50'));
  assert.ok(queryReceived.includes('accountIDs=line'));
});

test('7. listMessages: 正常系', async t => {
  const server = await startMockServer((req, res) => {
    assert.ok(req.url.startsWith('/v1/chats/'));
    assert.ok(decodeURIComponent(req.url).includes('!line_1:localhost'));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(MOCK_MESSAGES));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const result = await listMessages('!line_1:localhost', { limit: 50 }, {
    env: { BEEPER_API_BASE: `http://127.0.0.1:${port}`, BEEPER_ACCESS_TOKEN: 'test' },
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].id, '101');
});

test('8. sendMessage: 正常系', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'presend-api-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  writePreSendPass({ chatID: '!line_1:localhost', text: 'こんにちは', home });
  let requestBody = null;
  const server = await startMockServer((req, res) => {
    assert.equal(req.method, 'POST');
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      requestBody = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ chatID: '!line_1:localhost', pendingMessageID: 'pending-123' }));
    });
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const result = await sendMessage('!line_1:localhost', 'こんにちは', { replyToMessageID: '101' }, {
    env: { BEEPER_API_BASE: `http://127.0.0.1:${port}`, BEEPER_ACCESS_TOKEN: 'test', ORGIAST_HOME: home, SEND_APPROVAL_GATE: 'off' },
  });
  assert.equal(requestBody.text, 'こんにちは');
  assert.equal(requestBody.replyToMessageID, '101');
  assert.equal(result.pendingMessageID, 'pending-123');
});

test('9. 401 エラー: code = BEEPER_UNAUTHORIZED', async t => {
  const server = await startMockServer((req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'unauthorized' }));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  try {
    await getAccounts({
      env: { BEEPER_API_BASE: `http://127.0.0.1:${port}`, BEEPER_ACCESS_TOKEN: 'bad' },
    });
    assert.fail('should have thrown');
  } catch (err) {
    assert(err instanceof BeeperApiError);
    assert.equal(err.code, 'BEEPER_UNAUTHORIZED');
  }
});

test('10. 接続不能: code = BEEPER_DOWN', async t => {
  const port = 19999; // 使われていないポート
  try {
    await getAccounts({
      env: { BEEPER_API_BASE: `http://127.0.0.1:${port}`, BEEPER_ACCESS_TOKEN: 'test' },
      timeoutMs: 500, fetchImpl: refused,
    });
    assert.fail('should have thrown');
  } catch (err) {
    assert(err instanceof BeeperApiError);
    assert.equal(err.code, 'BEEPER_DOWN');
  }
});

test('11. 中継の接続失敗時は hosts を順に試し、成功先だけを base に書き戻す', async t => {
  const dir = createTempDir(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cfg = path.join(dir, 'gateway.json');
  fs.writeFileSync(cfg, JSON.stringify({ base: 'http://192.168.0.4:23380', hosts: ['http://000KimPC:23380'], token: 'secret-token' }));
  const calls = [];
  const result = await beeperFetch('/v1/accounts', { env: { BEEPER_GATEWAY_CONFIG: cfg }, fetchImpl: async url => {
    calls.push(String(url));
    if (calls.length === 1) return refused();
    return Response.json({ items: [] });
  } });
  assert.deepEqual(result, { items: [] });
  assert.deepEqual(calls, ['http://192.168.0.4:23380/v1/accounts', 'http://000KimPC:23380/v1/accounts']);
  const saved = JSON.parse(fs.readFileSync(cfg));
  assert.equal(saved.base, 'http://000KimPC:23380'); assert.equal(saved.token, 'secret-token');
});

test('12. 中継候補が全滅したエラーは試行先と宛先IP変更の可能性を示す', async t => {
  const dir = createTempDir(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cfg = path.join(dir, 'gateway.json');
  fs.writeFileSync(cfg, JSON.stringify({ base: 'http://old:23380', hosts: ['http://new:23380'], token: 'secret-token' }));
  await assert.rejects(beeperFetch('/v1/accounts', { env: { BEEPER_GATEWAY_CONFIG: cfg }, fetchImpl: refused }),
    error => error.code === 'BEEPER_DOWN' && /試行: http:\/\/old:23380, http:\/\/new:23380.*宛先IP変更の可能性/.test(error.message) && !error.message.includes('secret-token'));
});

function refused() {
  throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
}

function sendFixture(t, fetchImpl, params = {}, sleep = () => assert.fail('再試行禁止')) {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const chatID = 'fixture', text = '提出済みかどうかの確認から、お願いできますか？';
  writePreSendPass({ chatID, text, home });
  return sendMessage(chatID, text, params, { token: 'fixture', fetchImpl, sleep,
    env: { ORGIAST_HOME: home, SEND_APPROVAL_GATE: 'off' } });
}

test('送信ヘッダーの日本語・改行を復元し、従来のASCIIはそのまま扱う', async t => {
  await sendFixture(t, (_, init) => {
    const headers = Object.fromEntries(new Headers(init.headers));
    assert.equal(readSendHeader(headers, 'x-premise-source'), '通知書');
    assert.equal(readSendHeader(headers, 'x-premise-rechecked'), '確認\r\n済み');
    assert.equal(readSendHeader(headers, 'x-standing-permission'), '許可');
    assert.equal(headers['x-human-ask-ticket'], 'A%20B');
    assert.equal(readSendHeader(headers, 'x-human-ask-ticket'), 'A%20B');
    return Response.json({});
  }, { askTickets: ['A%20B'], premiseSources: ['通知書'], premiseRechecked: '確認\r\n済み', standingPermission: '許可' });
});

test('引数のTypeErrorは元の文を表示し、応答不明でも再送しない', async t => {
  await assert.rejects(sendFixture(t, () => { throw new TypeError('invalid header'); }),
    { code: 'SEND_REQUEST_INVALID', message: 'invalid header' });
  await assert.rejects(sendFixture(t, () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }); }),
    { code: 'BEEPER_ERROR' });
});

test('接続失敗のたびに待機と読み戻しを行い3回目で成功', async t => {
  const calls = [];
  let posts = 0;
  const result = await sendFixture(t, (_, { method }) => {
    calls.push(method);
    if (method === 'GET') return Response.json({ items: [] });
    if (++posts < 3) refused();
    return Response.json({ pendingMessageID: 'ok' });
  }, {}, ms => calls.push(ms));
  assert.equal(result.pendingMessageID, 'ok');
  assert.deepEqual(calls, ['POST', 2000, 'GET', 'POST', 5000, 'GET', 'POST']);
});

test('2分以内の同じ自分の発言は空白を除いて照合し再送しない', async t => {
  let posts = 0;
  const result = await sendFixture(t, (_, { method, body }) => {
    if (method === 'POST') { posts++; refused(); }
    assert.equal(body, undefined);
    const item = { text: '提出済みかどうかの確認から、\n お願いできますか？', isSender: true, timestamp: Date.now() - 1000 };
    return Response.json({ items: [{ ...item, isSender: false }, { ...item, timestamp: Date.now() - 121000 }, { ...item, id: 'found' }] });
  }, {}, () => {});
  assert.equal(posts, 1);
  assert.equal(result.pendingMessageID, 'found');
});

test('HTTPエラーと読み戻し失敗は再送しない', async t => {
  for (const status of [400, 503]) await assert.rejects(sendFixture(t, () => Response.json({}, { status })), { status });
  let posts = 0;
  await assert.rejects(sendFixture(t, (_, { method }) => {
    if (method === 'POST') posts++;
    refused();
  }, {}, () => {}), { code: 'BEEPER_DOWN' });
  assert.equal(posts, 1);
});

test('接続時間切れは最大3回まで、応答待ちの時間切れは1回で止める', async t => {
  for (const [code, expected] of [['UND_ERR_CONNECT_TIMEOUT', 3], ['UND_ERR_HEADERS_TIMEOUT', 1]]) {
    let posts = 0;
    await assert.rejects(sendFixture(t, (_, { method }) => {
      if (method === 'GET') return Response.json({ items: [] });
      posts++;
      throw new TypeError('fetch failed', { cause: { code } });
    }, {}, () => {}), { code: expected === 3 ? 'BEEPER_DOWN' : 'BEEPER_ERROR' });
    assert.equal(posts, expected);
  }
});

import { findChatsByTitle } from './beeper-api.mjs';

test('事故106 一覧のqueryを拒否し、タイトル検索の即ヒットなら一覧を読まない', async () => {
  const { chatLookup: f } = JSON.parse(fs.readFileSync(new URL('./fixtures/kaizen-106/incident-20261226.json', import.meta.url)));
  await assert.rejects(listChats({ query: f.query }), /findChatsByTitle/);
  const result = await findChatsByTitle(f.query, { readSearch: name => name === f.query && f.chatsSearch, readChats: () => assert.fail() });
  assert.deepEqual(result.matches, [f.target]);
  assert.equal(result.methods.length, 1);
});

test('事故106 一覧50件で諦めず正規化して検索、上限・循環・取得失敗は未完了', async () => {
  const first = { items: Array.from({ length: 50 }, (_, id) => ({ id, title: '別' })), hasMore: true, oldestCursor: 'p' };
  const readSearch = () => ({ items: [], hasMore: false });
  const readChats = ({ cursor, direction }) => cursor === 'p' && direction === 'before'
    ? { items: [{ id: 't', title: '同期 会　Ｌグループ' }], hasMore: false } : first;
  const found = await findChatsByTitle('同期会l', { readSearch, readChats });
  assert.equal(found.matches[0].id, 't');
  assert.equal(found.methods[1].count, 51);
  assert.equal(found.exhaustive, true);
  for (const opts of [{ readChats, maxPages: 1 }, { readChats: () => first },
    { readChats: () => ({ ...first, oldestCursor: null }) }, { readChats() { throw Error(); } }]) {
    assert.equal((await findChatsByTitle('対象', { readSearch, ...opts })).exhaustive, false);
  }
});

import { main as findChatCli } from './beeper-find-chat.mjs';

test('事故106 CLIは検索未完了で終了3、全走査済みなら0', async t => {
  const log = t.mock.method(console, 'log', () => {});
  const find = exhaustive => async () => ({ matches: [], exhaustive, methods: [{ method: '/v1/chats', count: 50, complete: exhaustive }] });
  assert.equal(await findChatCli(['会'], find(false)), 3);
  assert.match(log.mock.calls[0].arguments[0], /50件/);
  assert.match(log.mock.calls[1].arguments[0], /見つからないとは言えない/);
  assert.equal(await findChatCli(['会', '--json'], find(true)), 0);
  assert.equal(JSON.parse(log.mock.calls.at(-1).arguments[0]).exhaustive, true);
});
