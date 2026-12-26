import './test-fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { ipAllowed, matchRoute, tokenMatches, checkSendLimit, createGatewayServer, initToken, gatewayTokenPath, startCodeChangeMonitor } from './beeper-gateway.mjs';
import { resolveBeeperTarget, getGatewayConfig } from './beeper-api.mjs';
import { aiTextHash } from './lib/ai-send-evidence.mjs';

const premiseLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-check-beeper-gateway-'));
process.env.PREMISE_LOG_DIR = premiseLogDir;
process.on('exit', () => fs.rmSync(premiseLogDir, { recursive: true, force: true }));

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'beeper-gw-test-'));

test('ipAllowed: 社内LAN・Tailscale・自PCだけ通す', () => {
  assert.equal(ipAllowed('192.168.0.2'), true);
  assert.equal(ipAllowed('::ffff:192.168.0.24'), true);
  assert.equal(ipAllowed('100.73.174.121'), true);
  assert.equal(ipAllowed('127.0.0.1'), true);
  assert.equal(ipAllowed('::1'), true);
  assert.equal(ipAllowed('192.168.1.5'), false);
  assert.equal(ipAllowed('8.8.8.8'), false);
  assert.equal(ipAllowed('fe80::1'), false);
});

test('matchRoute: 読み取りとテキスト送信だけ', () => {
  assert.deepEqual(matchRoute('GET', '/v1/chats'), { kind: 'read', chatID: null });
  assert.equal(matchRoute('GET', '/v1/chats/search').kind, 'read');
  assert.deepEqual(matchRoute('POST', '/v1/chats/!abc%3Abeeper.local/messages'), { kind: 'send', chatID: '!abc:beeper.local' });
  assert.equal(matchRoute('POST', '/v1/assets/download'), null);
  assert.equal(matchRoute('DELETE', '/v1/chats/x'), null);
  assert.equal(matchRoute('POST', '/v1/chats'), null);
});

test('tokenMatches', () => {
  assert.equal(tokenMatches('Bearer abc', 'abc'), true);
  assert.equal(tokenMatches('Bearer abd', 'abc'), false);
  assert.equal(tokenMatches(undefined, 'abc'), false);
  assert.equal(tokenMatches('Bearer abc', ''), false);
});

test('initToken は値を返さず、既存を上書きしない', () => {
  const home = tmp();
  const r1 = initToken(home);
  assert.equal(r1.created, true);
  assert.equal('token' in r1, false);
  const v = fs.readFileSync(gatewayTokenPath(home), 'utf8');
  assert.ok(v.length >= 40);
  assert.equal(initToken(home).created, false);
  assert.equal(fs.readFileSync(gatewayTokenPath(home), 'utf8'), v);
});

test('checkSendLimit: 1チャット1時間3通', () => {
  const dir = tmp();
  const logPath = path.join(dir, 'log.jsonl');
  const now = Date.now();
  const line = (chatID) => JSON.stringify({ ts: new Date(now - 1000).toISOString(), kind: 'send', chatID, status: 200 });
  fs.writeFileSync(logPath, [line('a'), line('a'), line('a')].join('\n') + '\n');
  assert.match(checkSendLimit({ chatID: 'a', logPath, now }), /3通/);
  assert.equal(checkSendLimit({ chatID: 'b', logPath, now }), null);
});

async function withGateway(fn, { readOnly = false, cidrs, startedAt, codeMtimes } = {}) {
  const calls = [];
  const upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(req.method === 'POST' ? { pendingMessageID: 'p1', chatID: 'c' } : { items: [{ id: 'c1', title: '倉庫' }] }));
    });
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const dir = tmp();
  const gw = createGatewayServer({
    gatewayToken: 'gw-secret', upstreamBase: `http://127.0.0.1:${upstream.address().port}`,
    getUpstreamToken: () => 'beeper-secret', logPath: path.join(dir, 'gw.jsonl'), readOnly, allowedCidrs: cidrs,
    startedAt, codeMtimes, sendApproval: { env: { SEND_APPROVAL_GATE: 'off' } },
  });
  await new Promise(r => gw.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${gw.address().port}`;
  try { await fn({ base, calls, logPath: path.join(dir, 'gw.jsonl') }); } finally { gw.close(); upstream.close(); }
}

test('health は起動時刻とコード mtime を返す', async () => {
  const startedAt = '2026-11-29T04:00:00.000Z';
  const codeMtimes = { 'beeper-gateway.mjs': 123456789 };
  await withGateway(async ({ base }) => {
    const res = await fetch(`${base}/gateway/health`, { headers: { Authorization: 'Bearer gw-secret' } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, readOnly: false, startedAt, codeMtimes });
  }, { startedAt, codeMtimes });
});

test('コード mtime 変更で受付停止し、処理完了後に終了する', () => {
  const file = path.join(tmp(), 'beeper-gateway.mjs');
  let mtimeMs = 100, intervalCallback, closeCallback, exitCode;
  const server = { close(callback) { closeCallback = callback; } };
  const monitor = startCodeChangeMonitor({
    server,
    codePaths: [file],
    initialMtimes: { 'beeper-gateway.mjs': 100 },
    statSync: () => ({ mtimeMs }),
    setIntervalFn: callback => { intervalCallback = callback; return { unref() {} }; },
    clearIntervalFn() {},
    setTimeoutFn: () => ({ unref() {} }),
    exitFn: code => { exitCode = code; },
  });
  assert.equal(intervalCallback(), false);
  assert.equal(closeCallback, undefined);
  mtimeMs = 101;
  assert.equal(monitor.check(), true);
  assert.equal(typeof closeCallback, 'function');
  assert.equal(exitCode, undefined);
  closeCallback();
  assert.equal(exitCode, 0);
});

test('中継: トークンなしは 401、上流トークンは中継だけが付ける', async () => {
  await withGateway(async ({ base, calls, logPath }) => {
    assert.equal((await fetch(`${base}/v1/chats`)).status, 401);
    const ok = await fetch(`${base}/v1/chats/search?query=x`, { headers: { Authorization: 'Bearer gw-secret' } });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).items[0].title, '倉庫');
    assert.equal(calls[0].auth, 'Bearer beeper-secret');
    assert.equal(calls[0].url, '/v1/chats/search?query=x');
    const log = fs.readFileSync(logPath, 'utf8');
    assert.equal(log.includes('gw-secret'), false);
    assert.equal(log.includes('beeper-secret'), false);
  });
});

test('中継: 許可外ルート・許可外ネットワーク・読み取り専用', async () => {
  await withGateway(async ({ base, calls }) => {
    const h = { Authorization: 'Bearer gw-secret' };
    assert.equal((await fetch(`${base}/v1/assets/serve?url=x`, { headers: h })).status, 404);
    assert.equal((await fetch(`${base}/v1/chats/c/messages`, { method: 'POST', headers: h, body: JSON.stringify({ text: 'hi' }) })).status, 403);
    assert.equal(calls.length, 0);
  }, { readOnly: true });
  await withGateway(async ({ base }) => {
    assert.equal((await fetch(`${base}/v1/chats`, { headers: { Authorization: 'Bearer gw-secret' } })).status, 403);
  }, { cidrs: ['192.168.0.0/24'] });
});

test('中継: 送信はテキストのみ・本文はログに残さない・上限で429', async () => {
  await withGateway(async ({ base, calls, logPath }) => {
    const h = { Authorization: 'Bearer gw-secret', 'Content-Type': 'application/json' };
    const post = (b) => fetch(`${base}/v1/chats/c/messages`, { method: 'POST', headers: h, body: JSON.stringify(b) });
    assert.equal((await post({ text: '' })).status, 400);
    assert.equal((await post({ text: 'x', attachment: { uploadID: 'u' } })).status, 400);
    for (let i = 0; i < 3; i++) assert.equal((await post({ text: `本文${i}` })).status, 200);
    assert.equal((await post({ text: '4通目' })).status, 429);
    assert.equal(calls.filter(call => call.method === 'POST').length, 3);
    assert.equal(fs.readFileSync(logPath, 'utf8').includes('本文'), false);
    const sent = fs.readFileSync(logPath, 'utf8').trim().split('\n').map(JSON.parse).filter(row => row.kind === 'send' && row.status === 200);
    assert.deepEqual(sent.map(row => row.textHash), [0, 1, 2].map(i => aiTextHash(`本文${i}`)));
    assert(sent.every(row => row.messageID === 'p1'));
  });
});

test('gateway入口は空約束を403で止め、具体期限つき約束を通す', async () => {
  await withGateway(async ({ base, calls }) => {
    const h = { Authorization: 'Bearer gw-secret', 'Content-Type': 'application/json' };
    const post = text => fetch(`${base}/v1/chats/external/messages`, { method: 'POST', headers: h, body: JSON.stringify({ text }) });
    const blocked = await post('ありがとうございます。届け先の住所は確認してすぐこちらから返します。（AIが代理で送信しています）');
    assert.equal(blocked.status, 403);
    assert.ok((await blocked.json()).violations.some(item => item.code === 'EMPTY_PROMISE'));
    assert.equal(calls.length, 0);
    assert.equal((await post('届け先は本社（栃木県鹿沼市上野町281-4）でお願いします。12月12日15時までに作業届の控えをお送りします。')).status, 200);
    assert.equal(calls.filter(call => call.method === 'POST').length, 1);
  });
});

test('resolveBeeperTarget: 中継設定があれば中継を優先（Beeper 本体は 000 だけ）', () => {
  const dir = tmp();
  const cfg = path.join(dir, 'gw.json');
  fs.writeFileSync(cfg, JSON.stringify({ base: 'http://192.168.0.4:23380', token: 't' }));
  const noLocal = path.join(dir, 'noappdata');
  const t = resolveBeeperTarget({ env: { BEEPER_GATEWAY_CONFIG: cfg }, appData: noLocal });
  assert.equal(t.via, 'gateway');
  assert.equal(t.baseUrl, 'http://192.168.0.4:23380');
  assert.equal(resolveBeeperTarget({ env: { BEEPER_GATEWAY_CONFIG: cfg, BEEPER_ACCESS_TOKEN: 'L' }, appData: noLocal }).via, 'gateway');
  assert.equal(resolveBeeperTarget({ env: { BEEPER_GATEWAY_CONFIG: cfg, BEEPER_ACCESS_TOKEN: 'L', BEEPER_PREFER_LOCAL: '1' }, appData: noLocal }).via, 'local');
  assert.equal(resolveBeeperTarget({ env: { BEEPER_ACCESS_TOKEN: 'L' }, appData: noLocal }).via, 'local');
  assert.equal(resolveBeeperTarget({ env: {}, appData: noLocal }).via, 'none');
  assert.equal(getGatewayConfig({ env: {} }), null);
});

import { encodeSendHeaders } from './lib/beeper-headers.mjs';

test('事故106 チャット検索への書換えと横断検索', async () => {
  await withGateway(async ({ base, calls, logPath }) => {
    const headers = { Authorization: 'Bearer gw-secret' };
    const response = await fetch(base + '/v1/chats?query=meeting&limit=12', { headers });
    assert.equal(response.headers.get('x-gateway-rewrite'), '/v1/chats/search');
    assert.equal(calls[0].url, '/v1/chats/search?query=meeting&limit=12');
    assert.match(fs.readFileSync(logPath, 'utf8'), /chats-query-rewrite/);
    assert.equal((await fetch(base + '/v1/search?query=test', { headers })).status, 200);
    assert.equal(calls[1].url, '/v1/search?query=test');
  });
});

const incident = JSON.parse(fs.readFileSync(new URL('./fixtures/kaizen-106/incident-20261226.json', import.meta.url)));
async function meetingGateway(t, env = {}, { approval = 'off', searchFails = false } = {}) {
  const posts = [], logPath = path.join(tmp(), 'gw.jsonl');
  const gw = createGatewayServer({
    gatewayToken: 'mock', getUpstreamToken: () => 'stub', logPath, env,
    clock: () => new Date(incident.incidentAt), humanAsk: { mode: 'off' },
    sendApproval: { env: { SEND_APPROVAL_GATE: approval }, isInternal: () => false, isAiChat: () => false },
    fetchImpl: async (url, init) => {
      const { pathname, searchParams: q } = new URL(url);
      if (init.method === 'POST') { posts.push(pathname); return Response.json({ pendingMessageID: 'p' }); }
      if (pathname === '/v1/messages/search') {
        if (searchFails || q.get('limit') !== '20') throw Error();
        return Response.json(incident.searchPages[q.get('query')]?.[q.get('cursor') === 'c1' && q.get('direction') === 'before' ? 1 : 0] || { items: [] });
      }
      if (pathname.endsWith('/messages')) return Response.json({ items: [] });
      return Response.json(incident.chats[decodeURIComponent(pathname.split('/').pop())] || {});
    },
  });
  await new Promise(resolve => gw.listen(0, '127.0.0.1', resolve));
  t.after(() => gw.close());
  const base = 'http://127.0.0.1:' + gw.address().port;
  const headers = { authorization: 'Bearer mock' };
  const post = ({ chatID, text }, extra = {}) => fetch(base + '/v1/chats/' + encodeURIComponent(chatID) + '/messages',
    { method: 'POST', headers: { ...headers, ...encodeSendHeaders(extra) }, body: JSON.stringify({ text }) });
  return { base, headers, posts, post, logPath };
}

test('事故106 既存リンクの読み取りにも認証と日付検証が必要', async t => {
  const { base, headers, posts } = await meetingGateway(t);
  const url = base + '/gateway/meeting-links?date=';
  assert.equal((await fetch(url + '2026-12-27')).status, 401);
  assert.equal((await fetch(url + '2026-02-30', { headers })).status, 400);
  const result = await (await fetch(url + '2026-12-27', { headers })).json();
  assert.equal(result.links[0].url, incident.existingLink);
  assert.equal(result.pages, 3);
  assert.equal(posts.length, 0);
});

test('事故106 409/422ではPOSTなし。日本語の確認理由・個別宛・内容ありは通す', async t => {
  const { post, posts, logPath } = await meetingGateway(t);
  const [wrong, , , thin, full] = incident.outgoing;
  const conflict = await post(wrong, { 'x-meeting-link-confirmed': '短い' });
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).detail, /瞑想会グループ/);
  assert.equal((await post(thin)).status, 422);
  assert.equal(posts.length, 0);
  const reason = '主催者に個別の案内を確認済み';
  assert.equal((await post(wrong, { 'x-meeting-link-confirmed': reason })).status, 200);
  assert.equal((await post(thin, { 'x-announce-content-confirmed': reason })).status, 200);
  assert.equal((await post({ ...thin, chatID: wrong.chatID })).status, 200);
  assert.equal((await post(full)).status, 200);
  assert.equal(posts.length, 4);
  const log = fs.readFileSync(logPath, 'utf8');
  assert.ok(log.includes(reason));
  assert.doesNotMatch(log, /https?:|シェア会|REDACTED/);
});

for (const mode of ['warn', 'off']) test('事故106 ' + mode + ' は両方の送信を通す', async t => {
  const { post, posts, logPath } = await meetingGateway(t, { MEETING_LINK_GATE: mode, ANNOUNCE_CONTENT_GATE: mode });
  for (const index of [0, 3]) assert.equal((await post(incident.outgoing[index])).status, 200);
  assert.equal(posts.length, 2);
  const log = fs.readFileSync(logPath, 'utf8');
  for (const reason of ['meeting-link-conflict', 'announce-content-missing']) assert.equal(log.includes(reason), mode === 'warn');
});

test('事故106 確認理由があっても承認のない社外送信は止める', async t => {
  const { post, posts } = await meetingGateway(t, {}, { approval: 'block' });
  const response = await post(incident.outgoing[0], { 'x-meeting-link-confirmed': '主催者に個別の案内を確認済み' });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).message, 'send-approval-gate');
  assert.equal(posts.length, 0);
});

test('事故106 検索失敗は記録して通し、本文とURLは記録しない', async t => {
  const { post, posts, logPath } = await meetingGateway(t, {}, { searchFails: true });
  assert.equal((await post(incident.outgoing[0])).status, 200);
  assert.equal(posts.length, 1);
  const log = fs.readFileSync(logPath, 'utf8');
  assert.match(log, /meeting-link-unknown/);
  assert.doesNotMatch(log, /https?:|シェア会/);
});
