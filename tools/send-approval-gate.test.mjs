import { requestServer } from './test-fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGatewayServer } from './beeper-gateway.mjs';
import { sendMessage } from './beeper-api.mjs';
import { writePreSendPass } from './lib/pre-send-marker.mjs';
import { checkSendApproval, isAiChatId, readConsumed } from './lib/send-approval-gate.mjs';
import { isAiRecipient } from './lib/pre-send-reply-check.mjs';
import { loadInternalSenders } from './lib/internal-senders.mjs';
import { approvals, granted, config, bodyB, bodyC, at, chats, approvalChatID } from './test-fixtures/send-approval/incident.mjs';

process.env.PREMISE_GATE = 'off';
function fixture(t, options = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-approval-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const logPath = path.join(home, '.claude', 'logs', 'beeper-gateway.jsonl');
  const ledger = path.join(path.dirname(logPath), 'send-approval-consumed.jsonl');
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    const pathname = decodeURIComponent(new URL(url).pathname);
    if (init.method === 'POST') {
      await options.onPost?.();
      if (options.sendFailure) throw new Error('mock connection failed');
      if (options.brokenJSON) return new Response('{', { status: 200 });
      return Response.json({ pendingMessageID: 'p1' }, { status: options.sendStatus || 200 });
    }
    if (pathname === `/v1/chats/${approvalChatID}/messages`) {
      if (options.readFailure) return Response.json({}, { status: 500 });
      return Response.json({ items: options.messages || granted() });
    }
    const chat = chats.find(c => pathname === `/v1/chats/${c.id}`);
    if (chat) return options.metadataFailure ? Response.json({}, { status: 500 }) : Response.json(chat);
    return Response.json({ items: [] });
  };
  const server = createGatewayServer({ gatewayToken: 'test-secret', getUpstreamToken: () => 'upstream-secret', logPath,
    fetchImpl, humanAsk: { mode: 'off' }, sendApproval: { config, now: at('14:52:00'), env: { SEND_APPROVAL_GATE: options.mode || 'block' } } });
  const post = (text = bodyB, chatID = 'B', headers = {}) => requestServer(server, `http://test/v1/chats/${encodeURIComponent(chatID)}/messages`, {
    method: 'POST', headers: { Authorization: 'Bearer test-secret', ...headers }, body: JSON.stringify({ text }),
  });
  return { post, calls, home, ledger, logPath, fetchImpl };
}

test('中継: 実データBは403 NO_SHOWN_BODY、本人特定の時刻と分類を返す', async t => {
  const f = fixture(t, { messages: approvals });
  const response = await f.post(); const result = await response.json();
  assert.equal(response.status, 403); assert.equal(result.code, 'NO_SHOWN_BODY');
  assert.ok(result.reasons.includes('金さんの返事 14:51 は本人特定（IDENTITY_ONLY）'));
  assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 0);
});
test('中継: 全文を見せても本人特定だけなら403 IDENTITY_ONLY', async t => {
  const f = fixture(t, { messages: granted('bくんは受信者Bさん') });
  const response = await f.post(); assert.equal(response.status, 403); assert.equal((await response.json()).code, 'IDENTITY_ONLY');
});
test('中継: 承認で1回成功・台帳1行、同じ承認の再送は403', async t => {
  const f = fixture(t);
  assert.equal((await f.post()).status, 200);
  assert.equal(readConsumed(f.ledger).length, 1);
  assert.equal(readConsumed(f.ledger)[0].chatID, 'B');
  const second = await f.post(); assert.equal(second.status, 403); assert.equal((await second.json()).code, 'ALREADY_CONSUMED');
  assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 1);
  assert.ok(f.calls.some(c => c.url.endsWith('/messages?limit=100')));
  assert.equal(fs.readFileSync(f.logPath, 'utf8').includes(bodyB), false);
});
test('中継: 1文字変更は403 BODY_MISMATCHと行・文字位置', async t => {
  const f = fixture(t); const response = await f.post(bodyB.replace('（月）', '（火）'));
  assert.equal(response.status, 403); const r = await response.json(); assert.equal(r.code, 'BODY_MISMATCH');
  assert.match(r.reasons.join(' '), /1行目・\d+文字目/);
  const log = fs.readFileSync(f.logPath, 'utf8'); assert.match(log, /"reason":"send-approval"/); assert.equal(log.includes('（火）'), false);
});
test('中継: Cのカード承認はBeeperでの送り直しに流用しない', async t => {
  const f = fixture(t, { messages: approvals }); const response = await f.post(bodyC, 'C');
  assert.equal(response.status, 403); assert.equal((await response.json()).code, 'NO_SHOWN_BODY');
});
test('中継: 社内・承認チャットは承認不要', async t => {
  const f = fixture(t, { messages: [] });
  const internal = loadInternalSenders().beeperInternalChats[0].chatId;
  assert.equal((await f.post('こんにちは', internal)).status, 200);
  assert.equal((await f.post('こんにちは', approvalChatID)).status, 200);
  assert.equal(f.calls.some(c => c.url.endsWith('/messages?limit=100')), false);
});
test('中継: warn は記録のみ、off は承認の取得・判定をしない', async t => {
  const warn = fixture(t, { messages: approvals, mode: 'warn' });
  assert.equal((await warn.post()).status, 200); assert.match(fs.readFileSync(warn.logPath, 'utf8'), /NO_SHOWN_BODY/);
  assert.equal(readConsumed(warn.ledger).length, 0);
  const off = fixture(t, { mode: 'off', readFailure: true });
  assert.equal((await off.post()).status, 200);
  assert.equal(off.calls.some(c => /limit=100|\/chats\/B$/.test(c.url)), false);
});
test('中継: 読み込み失敗と不明な宛先は安全側、失敗送信は消費しない', async t => {
  const failed = fixture(t, { readFailure: true }); const r = await failed.post();
  assert.equal(r.status, 403); assert.equal((await r.json()).code, 'APPROVAL_READ_FAILED');
  const unknown = fixture(t, { metadataFailure: true }); assert.equal((await unknown.post()).status, 403);
  const upstream = fixture(t, { sendStatus: 500 }); assert.equal((await upstream.post()).status, 500);
  assert.equal(readConsumed(upstream.ledger).length, 0); assert.equal(fs.existsSync(upstream.ledger + '.lock'), false);
});
test('中継: 常設許可のIDと本文を両方照合する', async t => {
  const f = fixture(t, { readFailure: true });
  assert.equal((await f.post('フォローアップのご連絡', 'B', { 'x-standing-permission': 'sales-1day-followup' })).status, 200);
  const rejected = await f.post(bodyB, 'B', { 'x-standing-permission': 'sales-1day-followup' });
  assert.equal(rejected.status, 403); assert.equal((await rejected.json()).code, 'STANDING_PERMISSION_MISMATCH');
});
test('中継: 並行する同じ承認の送信は一度だけ上流へ進む', async t => {
  let release, started;
  const waiting = new Promise(resolve => { started = resolve; });
  const hold = new Promise(resolve => { release = resolve; });
  const f = fixture(t, { onPost: async () => { started(); await hold; } });
  const first = f.post(); await waiting;
  const second = await f.post(); assert.equal(second.status, 403);
  release(); assert.equal((await first).status, 200);
  assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 1); assert.equal(readConsumed(f.ledger).length, 1);
});
test('承認台帳ロック: 120秒超の非preserveだけ引き取り、120秒以内は止める', async t => {
  const stale = fixture(t);
  fs.mkdirSync(path.dirname(stale.ledger), { recursive: true });
  fs.writeFileSync(stale.ledger + '.lock', JSON.stringify({ pid: 1, at: at('14:49:59'), preserve: false }));
  let warning = '';
  const originalWarn = console.warn;
  console.warn = message => { warning += message; };
  t.after(() => { console.warn = originalWarn; });
  assert.equal((await stale.post()).status, 200);
  assert.match(warning, /STALE_LOCK_TAKEN/);
  assert.match(fs.readFileSync(path.join(path.dirname(stale.ledger), 'send-approval-gate.jsonl'), 'utf8'), /STALE_LOCK_TAKEN/);
  assert.equal(fs.existsSync(stale.ledger + '.lock'), false);

  const fresh = fixture(t);
  fs.mkdirSync(path.dirname(fresh.ledger), { recursive: true });
  fs.writeFileSync(fresh.ledger + '.lock', JSON.stringify({ pid: 1, at: at('14:50:01'), preserve: false }));
  const response = await fresh.post();
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'APPROVAL_LEDGER_FAILED');
  assert.equal(fresh.calls.filter(c => c.init.method === 'POST').length, 0);
});
test('承認台帳ロック: preserveは時間に関係なく止め、照合案内とパスを返す', async t => {
  const f = fixture(t);
  fs.mkdirSync(path.dirname(f.ledger), { recursive: true });
  fs.writeFileSync(f.ledger + '.lock', JSON.stringify({ pid: 1, at: at('12:00:00'), preserve: true }));
  const response = await f.post(); const result = await response.json();
  assert.equal(response.status, 403); assert.equal(result.code, 'APPROVAL_LEDGER_FAILED');
  assert.match(result.reasons.join(' '), /送信後の台帳書込に失敗したロックがあります/);
  assert.ok(result.reasons.join(' ').includes(f.ledger + '.lock'));
  assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 0);
});
test('共通判定: Museは社内、壊れた応答は読取失敗', async t => {
  const f = fixture(t);
  const shared = { chatID: 'x', text: 'text', config, consumedPath: f.ledger, env: {}, isInternal: () => false };
  const muse = await checkSendApproval({ ...shared, readChat: async () => ({ accountID: 'muse.x' }), readMessages: async () => assert.fail('読まない') });
  assert.equal(muse.ok, true);
  const broken = await checkSendApproval({ ...shared, readChat: async () => ({}), readMessages: async () => ({ wrong: [] }) });
  assert.equal(broken.code, 'APPROVAL_READ_FAILED'); broken.release();
});
test('ローカル直送も同じゲート・同じ消費台帳を使う', async t => {
  const f = fixture(t);
  const options = { fetchImpl: f.fetchImpl, env: { ORGIAST_HOME: f.home, BEEPER_API_BASE: 'http://local.test', BEEPER_ACCESS_TOKEN: 'mock' }, sendApproval: { config, now: at('14:52:00') } };
  writePreSendPass({ chatID: 'B', text: bodyB, home: f.home });
  assert.equal((await sendMessage('B', bodyB, {}, options)).pendingMessageID, 'p1');
  assert.equal(readConsumed(f.ledger).length, 1);
  await assert.rejects(sendMessage('B', bodyB, {}, options), error => error.status === 403 && error.code === 'ALREADY_CONSUMED');
  const response = await f.post(); assert.equal((await response.json()).code, 'ALREADY_CONSUMED');
});
test('ローカル直送: 本人特定は403、上流POSTなし', async t => {
  const f = fixture(t, { messages: approvals });
  writePreSendPass({ chatID: 'B', text: bodyB, home: f.home });
  await assert.rejects(sendMessage('B', bodyB, {}, { fetchImpl: f.fetchImpl, env: { ORGIAST_HOME: f.home, BEEPER_ACCESS_TOKEN: 'mock' },
    sendApproval: { config, now: at('14:52:00') } }), error => error.status === 403 && error.code === 'NO_SHOWN_BODY');
  assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 0);
});
test('ローカル直送: 2xx後に応答JSONが壊れていても承認を消費する', async t => {
  const f = fixture(t, { brokenJSON: true });
  writePreSendPass({ chatID: 'B', text: bodyB, home: f.home });
  await assert.rejects(sendMessage('B', bodyB, {}, { fetchImpl: f.fetchImpl, env: { ORGIAST_HOME: f.home, BEEPER_ACCESS_TOKEN: 'mock' },
    sendApproval: { config, now: at('14:52:00') } }));
  assert.equal(readConsumed(f.ledger).length, 1);
  assert.equal(fs.existsSync(f.ledger + '.lock'), false);
});
test('中継: 送信失敗は未消費・ロック解放、台帳書込失敗は再送ロックを残す', async t => {
  const down = fixture(t, { sendFailure: true });
  assert.equal((await down.post()).status, 502); assert.equal(readConsumed(down.ledger).length, 0);
  assert.equal(fs.existsSync(down.ledger + '.lock'), false);
  const broken = fixture(t, { onPost: async () => fs.mkdirSync(broken.ledger) });
  assert.equal((await broken.post()).status, 502);
  assert.equal(fs.existsSync(broken.ledger + '.lock'), true);
  assert.equal(JSON.parse(fs.readFileSync(broken.ledger + '.lock', 'utf8')).preserve, true);
  const blocked = await broken.post(); assert.equal(blocked.status, 403);
  assert.ok((await blocked.json()).reasons.join(' ').includes(broken.ledger + '.lock'));
  assert.equal(broken.calls.filter(c => c.init.method === 'POST').length, 1);
});
test('共通判定: 消費台帳の破損は未消費扱いに戻さない', async t => {
  const f = fixture(t);
  fs.mkdirSync(path.dirname(f.ledger), { recursive: true }); fs.writeFileSync(f.ledger, '{"other":"data"}\n');
  const response = await f.post(); assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'APPROVAL_READ_FAILED');
  assert.equal(f.calls.filter(c => c.init.method === 'POST').length, 0);
});

test('登録されたAIだけ承認不要、未登録の社外宛ては承認なしで停止', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-ai-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const check = chatID => checkSendApproval({
    chatID, text: '確認用', config, env: { ORGIAST_HOME: home },
    isAiChat: id => id === 'fixture-bot', isInternal: () => false,
    readChat: async () => ({}), readMessages: async () => [],
  });
  const ai = await check('fixture-bot');
  assert.equal(ai.decision, 'pass');
  assert.deepEqual(ai.reasons, ['AI のチャット']);
  const external = await check('fixture-external');
  try { assert.equal(external.decision, 'block'); } finally { external.release?.(); }
});

test('承認の門の AI チャット判定は、送信前チェックの判定と同じ答えを返す', () => {
  const { aiChats = [] } = JSON.parse(fs.readFileSync(new URL('../config/human-ask-routes.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
  for (const id of [...aiChats, 'fixture-not-registered', '', undefined]) {
    assert.equal(isAiChatId(id), isAiRecipient([id]));
  }
  assert.equal(isAiChatId('fixture-not-registered'), false);
});
