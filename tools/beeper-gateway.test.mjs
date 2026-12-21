import './test-fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import { loadUsageConfig, usageDir, writeJSON, weekWindow } from './lib/grobo-usage-guard.mjs';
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

async function withGateway(fn, { readOnly = false, cidrs, startedAt, codeMtimes, usageConfig, count } = {}) {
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
  if (count !== undefined) writeJSON(path.join(usageDir(dir), 'state.json'), { complete: true, count, observedAt: new Date().toISOString(), week: weekWindow(Date.now(), usageConfig) });
  const gw = createGatewayServer({
    gatewayToken: 'gw-secret', upstreamBase: `http://127.0.0.1:${upstream.address().port}`,
    getUpstreamToken: () => 'beeper-secret', logPath: path.join(dir, 'gw.jsonl'), readOnly, allowedCidrs: cidrs,
    startedAt, codeMtimes, usageConfig, usageHome: dir, sendApproval: { env: { SEND_APPROVAL_GATE: 'off' } },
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

const groboConfig = { ...loadUsageConfig(), chatIDs: ['grobo'], weeklyBudget: 100 };
for (const [text, count, expected, status] of [['見回り済み、新規0件', 0, 'null_report', 200], ['判断依頼が1件', 85, 'budget_hold', 429]]) {
  test('Grok送信を中継で抑止しupstreamに渡さない: ' + expected + count, async () => {
    await withGateway(async ({base, calls, logPath}) => {
      const r = await fetch(base + '/v1/chats/grobo/messages', {method:'POST',headers:{Authorization:'Bearer gw-secret','Content-Type':'application/json'},body:JSON.stringify({text})});
      assert.equal(r.status,status); const body = await r.json(); assert.equal(expected === 'budget_hold' ? body.error : body.suppressed, expected === 'budget_hold' ? 'grobo_budget_hold' : expected); assert.equal(calls.length,0);
      const log = fs.readFileSync(logPath,'utf8'); assert.ok(!log.includes(text));
      assert.equal(checkSendLimit({chatID:'grobo',logPath}),null);
    },{usageConfig:groboConfig,count});
  });
}
test('Grok本物の報告・85%の急ぎ・許可リスト空の95%急ぎは通して計上する', async () => {
  for (const [text,count] of [['0件だが異常報告あり',0],['[GROBO-URGENT] 復旧依頼',85],['[GROBO-URGENT] 復旧依頼',95]]) await withGateway(async ({base,calls,logPath}) => {
    const r=await fetch(base+'/v1/chats/grobo/messages',{method:'POST',headers:{Authorization:'Bearer gw-secret','Content-Type':'application/json'},body:JSON.stringify({text})});
    const body = await r.json(); assert.equal(r.status, 200, JSON.stringify(body)); assert.equal(body.pendingMessageID,'p1'); assert.deepEqual(calls.map(call => call.method), ['GET', 'POST']);
    const log=fs.readFileSync(logPath,'utf8'); assert.ok(!log.includes(text)); assert.match(log,/prefixHash/);
  },{usageConfig:groboConfig,count});
});
