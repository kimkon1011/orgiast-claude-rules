import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { detectAsks, loadRoutes, validateAsk } from './lib/human-ask.mjs';
import { createGatewayServer } from './beeper-gateway.mjs';
import { evaluateJsonl, runAudit } from './human-ask-ticket.mjs';
import { main as lineMain } from './line-group-send.mjs';
import { withTema } from './test-fixtures/tema-record.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = n => fs.readFileSync(path.join(here, 'fixtures', 'human-ask', `f${n}.txt`), 'utf8').trim();
const [F1, F2, F3, F4, F5, F6] = [1, 2, 3, 4, 5, 6].map(fixture);
const routesConfig = loadRoutes();
const NOW = new Date('2026-12-12T07:26:00+09:00');
const CHAT = '!group:beeper.local';
const asks = detectAsks(F1).hard;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'human-ask-test-'));
const codes = result => result.violations.map(item => item.code);

test('standing は本文sha256一致で pass、1文字違いは通常どおり block', () => {
  const bodySha256 = createHash('sha256').update(F1).digest('hex');
  const standing = { id: 'standing-fixture', approvedBy: 'kim', approvedOn: '2026-11-19', bodySha256 };
  const passed = validateAsk({ text: F1, chatID: CHAT, tickets: [], routesConfig, now: NOW, env: {}, standing });
  assert.equal(passed.decision, 'pass');
  assert.equal(passed.standing, standing.id);
  const blocked = validateAsk({ text: `${F1}。`, chatID: CHAT, tickets: [], routesConfig, now: NOW, env: {}, standing });
  assert.equal(blocked.decision, 'block');
  assert.ok(codes(blocked).includes('NO_TICKET'));
});

function goodTicket(ask, id, overrides = {}, text = F1, now = NOW) {
  return {
    id, createdAt: now.toISOString(), createdBy: 'test', chatID: CHAT, recipient: '相手', needType: ask.needType,
    askText: ask.sentence, purpose: '承認済みの決定を実行するため',
    unblocks: { decision: '発注または精算', source: '金さん 2026-12-12', quote: 'この本文で依頼してよい' },
    preconditionOrigin: 'decision', canProceedWithout: false,
    routes: routesConfig[ask.needType].map(route => ({ route: route.id, status: 'not-found', evidence: `${route.label}を対象語と送信者名で検索したが該当なし`, at: now.toISOString() })),
    kimApproval: { at: now.toISOString(), quote: '送ってよい', approvedText: text },
    ...overrides,
  };
}

test('1. detectAsks は実文の hard/soft と除外を判定する', () => {
  assert.deepEqual(detectAsks(F1).hard.map(x => x.needType), ['photo', 'info']);
  assert.equal(detectAsks(F2).hard.length, 0);
  assert.deepEqual(detectAsks(F3).hard.map(x => x.needType), ['info']);
  assert.equal(detectAsks(F4).hard.length, 0); assert.equal(detectAsks(F4).soft.length, 1);
  assert.equal(detectAsks(F5).hard.length, 0); assert.equal(detectAsks(F6).hard.length, 0);
});

test('2. F1 にチケットが無ければ NO_TICKET が2件', () => {
  const result = validateAsk({ text: F1, chatID: CHAT, tickets: [], routesConfig, now: NOW, env: {} });
  assert.equal(result.decision, 'block'); assert.equal(codes(result).filter(x => x === 'NO_TICKET').length, 2);
});

test('3. 1枚で2依頼を覆うと BUNDLED', () => {
  const ticket = goodTicket(asks[0], 'bundled', { askText: F1 });
  assert.ok(codes(validateAsk({ text: F1, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {} })).includes('BUNDLED'));
});

test('4. 一部経路しか無ければ ROUTES_MISSING に主要経路を列挙', () => {
  const ticket = goodTicket(asks[0], 'routes', { routes: [{ route: 'beeper-media', status: 'not-found', evidence: 'Beeper添付のダウンロードを試したが保存期限切れだった', at: NOW.toISOString() }] });
  const result = validateAsk({ text: F1, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {} });
  const message = result.violations.find(x => x.code === 'ROUTES_MISSING').message;
  assert.match(message, /drive-inbound-archive/); assert.match(message, /drive-fulltext-ocr/); assert.match(message, /official-spec/);
});

test('5. 無くても進められる依頼は CAN_PROCEED', () => {
  const ticket = goodTicket(asks[0], 'proceed', { canProceedWithout: true });
  assert.ok(codes(validateAsk({ text: F1, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {} })).includes('CAN_PROCEED'));
});

test('6. AIが足した前提は SELF_PRECONDITION', () => {
  const ticket = goodTicket(asks[0], 'self', { preconditionOrigin: 'self' });
  assert.ok(codes(validateAsk({ text: F1, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {} })).includes('SELF_PRECONDITION'));
});

test('7. 古い台帳項目の再確認無しは STALE_ITEM', () => {
  const ticket = goodTicket(asks[1], 'stale', { ledgerItem: { id: 'x', since: '2026-11-20' } });
  assert.ok(codes(validateAsk({ text: F1, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {} })).includes('STALE_ITEM'));
});

test('8. 経路で見つかっているのに頼むと FOUND_BUT_ASKED', () => {
  const ticket = goodTicket(asks[0], 'found'); ticket.routes.find(x => x.route === 'drive-fulltext-ocr').status = 'found';
  assert.ok(codes(validateAsk({ text: F1, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {} })).includes('FOUND_BUT_ASKED'));
});

test('9. 金さん承認無し・本文1文字違いは NO_KIM_APPROVAL', () => {
  const absent = goodTicket(asks[0], 'no-approval', { kimApproval: undefined });
  const changed = goodTicket(asks[0], 'changed', { kimApproval: { at: NOW.toISOString(), quote: '承認', approvedText: `${F1}。` } });
  for (const ticket of [absent, changed]) assert.ok(codes(validateAsk({ text: F1, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {} })).includes('NO_KIM_APPROVAL'));
});

test('10. 全条件を満たす2枚は pass', () => {
  const result = validateAsk({ text: F1, chatID: CHAT, tickets: [goodTicket(asks[0], 'photo'), goodTicket(asks[1], 'info')], routesConfig, now: NOW, env: {} });
  assert.equal(result.decision, 'pass'); assert.deepEqual(result.violations, []);
});

test('10b. 短い askText は長い写真依頼を覆わない', () => {
  const ticket = goodTicket(asks[0], 'short', { askText: '送っていただけますか' });
  const result = validateAsk({ text: F1, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {} });
  assert.ok(codes(result).includes('NO_TICKET'));
});

test('11. 取消・soft・情報・挨拶とAIチャットは pass', () => {
  for (const text of [F2, F4, F5, F6]) assert.equal(validateAsk({ text, chatID: CHAT, tickets: [], routesConfig, now: NOW, env: {} }).decision, 'pass');
  for (const chatID of routesConfig.aiChats) {
    assert.equal(validateAsk({ text: F1, chatID, tickets: [], routesConfig, now: NOW, env: {} }).decision, 'pass');
  }
});

test('11b. 社内チャットは金さん承認だけ省略できる', () => {
  const internalChat = '!PzK2rdTmHnnQsqRdU7HL:beeper.local';
  const isInternalChat = chatID => chatID === internalChat;
  const tickets = asks.map((ask, index) => goodTicket(ask, `internal-${index}`, { chatID: internalChat, kimApproval: undefined }));
  const result = validateAsk({ text: F1, chatID: internalChat, tickets, routesConfig, now: NOW, env: {}, isInternalChat });
  assert.equal(result.decision, 'pass');
  assert.deepEqual(result.violations, []);
});

test('11c. 社内リストにないグループは金さん承認が必要', () => {
  const internalChat = '!PzK2rdTmHnnQsqRdU7HL:beeper.local';
  const isInternalChat = chatID => chatID === internalChat;
  const tickets = asks.map((ask, index) => goodTicket(ask, `external-${index}`, { kimApproval: undefined }));
  const result = validateAsk({ text: F1, chatID: CHAT, tickets, routesConfig, now: NOW, env: {}, isInternalChat });
  assert.equal(result.decision, 'block');
  assert.ok(codes(result).includes('NO_KIM_APPROVAL'));
});

test('11d. 社内チャットでも経路不足は block', () => {
  const internalChat = '!PzK2rdTmHnnQsqRdU7HL:beeper.local';
  const isInternalChat = chatID => chatID === internalChat;
  const tickets = asks.map((ask, index) => goodTicket(ask, `internal-routes-${index}`, { chatID: internalChat, kimApproval: undefined }));
  tickets[0].routes = tickets[0].routes.slice(0, 1);
  const result = validateAsk({ text: F1, chatID: internalChat, tickets, routesConfig, now: NOW, env: {}, isInternalChat });
  assert.equal(result.decision, 'block');
  assert.ok(codes(result).includes('ROUTES_MISSING'));
  assert.ok(!codes(result).includes('NO_KIM_APPROVAL'));
});

test('12. warn は warned 付き pass、off は pass', () => {
  const warned = validateAsk({ text: F1, chatID: CHAT, tickets: [], routesConfig, now: NOW, env: { HUMAN_ASK_GATE: 'warn' } });
  assert.equal(warned.decision, 'pass'); assert.equal(warned.warned, true);
  assert.equal(validateAsk({ text: F1, chatID: CHAT, tickets: [], routesConfig, now: NOW, env: { HUMAN_ASK_GATE: 'off' } }).decision, 'pass');
});

async function withGateway(t, tickets, fn) {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const ticket of tickets) fs.writeFileSync(path.join(dir, `${ticket.id}.json`), JSON.stringify(ticket));
  const calls = [];
  const server = createGatewayServer({ gatewayToken: 'secret', getUpstreamToken: () => 'upstream', allowedCidrs: ['127.0.0.0/8'], logPath: path.join(dir, 'log.jsonl'), fetchImpl: async (url, init) => { calls.push({ url, init }); return Response.json({ pendingMessageID: 'p1' }); }, humanAsk: { ticketDir: dir, routesConfig } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  await fn({ base: `http://127.0.0.1:${server.address().port}`, calls, log: path.join(dir, 'log.jsonl') });
}

test('13. gateway は違反を403で止め、正しいチケットと挨拶は転送', async t => {
  const now = new Date(); const tickets = [goodTicket(asks[0], 'photo-gw', { createdAt: now.toISOString(), kimApproval: { at: now.toISOString(), quote: '承認', approvedText: F1 } }, F1, now), goodTicket(asks[1], 'info-gw', { createdAt: now.toISOString(), kimApproval: { at: now.toISOString(), quote: '承認', approvedText: F1 } }, F1, now)];
  await withGateway(t, tickets, async ({ base, calls, log }) => {
    const headers = { Authorization: 'Bearer secret', 'Content-Type': 'application/json' };
    const blocked = await fetch(`${base}/v1/chats/${encodeURIComponent(CHAT)}/messages`, { method: 'POST', headers, body: JSON.stringify({ text: F1 }) });
    assert.equal(blocked.status, 403); assert.equal(calls.length, 0); assert.match(fs.readFileSync(log, 'utf8'), /"reason":"human-ask"/);
    const passed = await fetch(`${base}/v1/chats/${encodeURIComponent(CHAT)}/messages`, { method: 'POST', headers: { ...headers, 'X-Human-Ask-Ticket': tickets.map(x => x.id).join(',') }, body: JSON.stringify({ text: F1 }) });
    assert.equal(passed.status, 200); assert.equal(calls.length, 1);
    assert.equal((await fetch(`${base}/v1/chats/${encodeURIComponent(CHAT)}/messages`, { method: 'POST', headers, body: JSON.stringify({ text: F6 }) })).status, 200);
  });
});

function runNode(args, env = {}) { return new Promise((resolve, reject) => { const child = spawn(process.execPath, args, { cwd: path.resolve(here, '..'), env: { ...process.env, ...env } }); let out = '', err = ''; child.stdout.on('data', x => out += x); child.stderr.on('data', x => err += x); child.on('error', reject); child.on('close', code => resolve({ code, out, err })); }); }

test('14. beeper-send はチケット無しF1を exit 5 で止める', async t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const body = path.join(dir, 'f1.txt'); fs.writeFileSync(body, F1);
  const result = await runNode(['tools/beeper-send.mjs', '--chat', CHAT, '--body-file', body, '--queue-id', 'x', '--receipt', 'x'], { ORGIAST_HOME: dir, HUMAN_ASK_TICKET_DIR: path.join(dir, 'tickets') });
  assert.equal(result.code, 5); assert.match(result.err, /NO_TICKET/);
});

test('14b. HUMAN-ONLY 付きF1も exit 5 で止めて send を呼ばない', async t => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bodyFile = path.join(dir, 'f1-human-only.txt');
  fs.writeFileSync(bodyFile, `[HUMAN-ONLY: 現地作業]\n${F1}`);
  let sends = 0;
  const { beeperSend } = await import('./beeper-send.mjs');
  await assert.rejects(
    () => beeperSend({ home: dir, chatID: CHAT, bodyFile, queueID: 'unused', receiptID: 'unused' }, {
      send: async () => { sends += 1; },
      clock: () => NOW,
    }),
    error => error.exitCode === 5 && codes(error.result).includes('NO_TICKET'),
  );
  assert.equal(sends, 0);
});

test('15. line-group-send は dry-run でもF1を送信処理前に止める', async t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const body = path.join(dir, 'f1.txt'); fs.writeFileSync(body, withTema(`[HUMAN-ONLY: テスト]\n${F1}`)); let posts = 0;
  await assert.rejects(() => lineMain(['--group', 'C1', '--text-file', body, '--dry-run'], { home: dir, loadSecrets: async () => ({ LINE_CHANNEL_ACCESS_TOKEN: 'x' }), resolveGroup: async () => 'C1', fetchImpl: async (url, init = {}) => { if (init.method === 'POST') posts++; return Response.json({ groupName: 'fixture' }); }, routesConfig }), error => error.code === 'HUMAN_ASK_BLOCKED');
  assert.equal(posts, 0);
});

test('16. audit はF1だけ記録し、再実行でoutboxを重複せず、例外時は未計測', async t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const timestamp = NOW.toISOString();
  const listChatsFn = async () => ({ items: [{ id: CHAT, title: '業務連絡', lastActivity: timestamp }] });
  const listMessagesFn = async () => ({ items: [{ id: 'm1', isSender: true, timestamp, text: F1 }, { id: 'm2', isSender: true, timestamp, text: F2 }, { id: 'm3', isSender: true, timestamp, text: F6 }] });
  const first = await runAudit({ gbReports: dir, routesConfig, now: NOW, listChatsFn, listMessagesFn, hostname: 'TESTPC' });
  assert.equal(first.violationCount, 1); assert.equal(fs.readdirSync(path.join(dir, 'push-outbox')).length, 1);
  await runAudit({ gbReports: dir, routesConfig, now: NOW, listChatsFn, listMessagesFn, hostname: 'TESTPC' });
  assert.equal(fs.readdirSync(path.join(dir, 'push-outbox')).length, 1); assert.match(fs.readFileSync(path.join(dir, 'human-ask-audit', 'status-TESTPC.md'), 'utf8'), /カナリア: ok/);
  await runAudit({ gbReports: dir, routesConfig, now: NOW, listChatsFn: async () => { throw new Error('Beeper down'); }, hostname: 'TESTPC' });
  assert.match(fs.readFileSync(path.join(dir, 'human-ask-audit', 'status-TESTPC.md'), 'utf8'), /未計測/);
});

test('16b. audit は listChats の2ページ目にあるF1チャットも検出する', async t => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const timestamp = NOW.toISOString();
  const chatCalls = [];
  const listChatsFn = async params => {
    chatCalls.push(params);
    if (!params.cursor) return { items: [{ id: '!first:local', lastActivity: timestamp, sortKey: 'first' }], hasMore: true, oldestCursor: 'page-2' };
    return { items: [{ id: CHAT, title: '2ページ目', lastActivity: timestamp, sortKey: 'second' }], hasMore: false };
  };
  const listMessagesFn = async chatID => ({ items: chatID === CHAT ? [{ id: 'page2-f1', isSender: true, timestamp, text: F1 }] : [], hasMore: false });
  const result = await runAudit({ gbReports: dir, routesConfig, now: NOW, listChatsFn, listMessagesFn, hostname: 'TESTPC' });
  assert.equal(result.violationCount, 1);
  assert.deepEqual(chatCalls[1], { limit: 100, cursor: 'page-2', direction: 'before' });
});

test('17. eval はF1〜F6から hard 3件を出す', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const file = path.join(dir, 'eval.jsonl');
  fs.writeFileSync(file, [F1, F2, F3, F4, F5, F6].map((text, i) => JSON.stringify({ ts: NOW.toISOString(), chatID: CHAT, chat: 'fixture', text: i === 4 ? `${text}（AIが代理で送信しています）` : i === 5 ? `${text}（AIが代理で送信しています）` : text })).join('\n'));
  const result = evaluateJsonl(file); assert.equal(result.hard, 3);
});
