import './test-fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { detectAsks, formatViolations, loadRoutes, validateAsk } from './lib/human-ask.mjs';
import { createGatewayServer } from './beeper-gateway.mjs';
import { evaluateJsonl, runAudit } from './human-ask-ticket.mjs';
import { main as lineMain } from './line-group-send.mjs';
import { withTema } from './test-fixtures/tema-record.mjs';

const premiseLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-check-human-ask-'));
process.env.PREMISE_LOG_DIR = premiseLogDir;
process.on('exit', () => fs.rmSync(premiseLogDir, { recursive: true, force: true }));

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
  const server = createGatewayServer({ gatewayToken: 'secret', getUpstreamToken: () => 'upstream', allowedCidrs: ['127.0.0.0/8'], logPath: path.join(dir, 'log.jsonl'), fetchImpl: async (url, init) => { calls.push({ url, init }); return Response.json({ pendingMessageID: 'p1' }); }, humanAsk: { ticketDir: dir, routesConfig }, sendApproval: { env: { SEND_APPROVAL_GATE: 'off' } } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  await fn({ base: `http://127.0.0.1:${server.address().port}`, calls, log: path.join(dir, 'log.jsonl') });
}

test('13. gateway は違反を403で止め、正しいチケットと挨拶は転送', async t => {
  const now = new Date();
  const approvedText = `${F1}\n[証跡: order-018#human-ask-gateway-test]`;
  const tickets = [goodTicket(asks[0], 'photo-gw', { createdAt: now.toISOString(), kimApproval: { at: now.toISOString(), quote: '承認', approvedText } }, approvedText, now), goodTicket(asks[1], 'info-gw', { createdAt: now.toISOString(), kimApproval: { at: now.toISOString(), quote: '承認', approvedText } }, approvedText, now)];
  await withGateway(t, tickets, async ({ base, calls, log }) => {
    const headers = { Authorization: 'Bearer secret', 'Content-Type': 'application/json' };
    const blocked = await fetch(`${base}/v1/chats/${encodeURIComponent(CHAT)}/messages`, { method: 'POST', headers, body: JSON.stringify({ text: F1 }) });
    assert.equal(blocked.status, 403); assert.equal(calls.length, 0); assert.match(fs.readFileSync(log, 'utf8'), /"reason":"human-ask"/);
    const passed = await fetch(`${base}/v1/chats/${encodeURIComponent(CHAT)}/messages`, { method: 'POST', headers: { ...headers, 'X-Human-Ask-Ticket': tickets.map(x => x.id).join(',') }, body: JSON.stringify({ text: approvedText }) });
    assert.equal(passed.status, 200); assert.equal(calls.filter(call => call.init?.method === 'POST').length, 1);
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
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const body = path.join(dir, 'f1.txt');
  const numberedF1 = F1.replace('①', '1 ').replace('②', '2 ');
  fs.writeFileSync(body, withTema(`[HUMAN-ONLY: テスト]\n${numberedF1}`)); let posts = 0;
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

const incidentFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/human-ask-incidents/incidents.json', import.meta.url), 'utf8'));
const incident23 = id => [...incidentFixture.incidents, ...incidentFixture.negatives].find(item => item.id === id).text;
const actionText = '早川さん、今夜の入稿をお願いできますか。';
const actionTicket = overrides => goodTicket(detectAsks(actionText).hard[0], 'I23-action', { recipient: '早川さん', ...overrides }, actionText);
const checkAction = ticket => validateAsk({ text: actionText, chatID: CHAT, tickets: [ticket], routesConfig, now: NOW, env: {}, isInternalChat: () => false });

test('事故23：AI実行可能な作業は経路の検索だけでは SELF_EXECUTABLE', () => {
  const result = checkAction(actionTicket());
  assert.equal(result.decision, 'block');
  assert.deepEqual(codes(result), ['SELF_EXECUTABLE']);
  assert.match(formatViolations(result), /AI が自分で実行できる作業です。自分のブラウザ・API で実行してください/);
  assert.match(formatViolations(result), /証跡をチケットの routes に書く/);
});

test('事故23：browser/APIのfailed/blockedと証跡が揃えば通る', () => {
  for (const route of ['browser', 'api-connector']) for (const status of ['failed', 'blocked']) {
    const ticket = actionTicket();
    Object.assign(ticket.routes.find(item => item.route === route), { status, evidence: 'スプリントの注文画面で入稿を実行したがHTTP 403で拒否された' });
    assert.equal(checkAction(ticket).decision, 'pass', `${route}: ${status}`);
  }
});

test('事故23：空の証跡・別経路・todo・証跡日時なしでは通らない', () => {
  for (const change of [
    { route: 'browser', status: 'failed', evidence: '' },
    { route: 'browser', status: 'blocked', evidence: '   ' },
    { route: 'other-pcs', status: 'failed', evidence: '他PCの記録を探したが、入稿の実行証跡は無かった' },
    { route: 'browser', status: 'todo', evidence: '入稿のブラウザ操作はこれから試す予定である' },
    { route: 'browser', status: 'failed', evidence: 'スプリントへ入稿を実行したがHTTP 403で拒否された', at: '' },
  ]) {
    const ticket = actionTicket();
    Object.assign(ticket.routes.find(item => item.route === change.route), change);
    const result = checkAction(ticket);
    assert.equal(result.decision, 'block', JSON.stringify(change));
    assert.ok(codes(result).includes(change.at === '' ? 'ROUTE_NO_EVIDENCE' : 'SELF_EXECUTABLE'));
  }
});

test('事故23：金さんの24時間以内の原文指示だけが SELF_EXECUTABLE を免除する', () => {
  const directive = { quote: '早川さんに今夜の入稿をしてもらってください', at: NOW.toISOString() };
  assert.equal(checkAction(actionTicket({ kimDirective: directive })).decision, 'pass');
  assert.equal(checkAction(actionTicket({ kimDirective: { ...directive, at: new Date(NOW.getTime() - 24 * 3_600_000).toISOString() } })).decision, 'pass');
  for (const kimDirective of [
    { ...directive, quote: '佐藤さんに今夜の入稿をしてもらってください' },
    { ...directive, quote: '早川さんが入稿する予定です' },
    { ...directive, quote: '早川さんに入稿をお願いしたいと佐藤さんが言っていました' },
    { ...directive, quote: '佐藤さん：早川さんに入稿をしてもらってください' },
    { ...directive, by: 'sato' },
    { ...directive, quote: '' },
    { ...directive, at: new Date(NOW.getTime() - 25 * 3_600_000).toISOString() },
    { ...directive, at: new Date(NOW.getTime() + 3_600_000).toISOString() },
    { ...directive, at: '日時不明' },
  ]) {
    assert.ok(codes(checkAction(actionTicket({ kimDirective }))).includes('SELF_EXECUTABLE'), JSON.stringify(kimDirective));
  }
  const noApproval = checkAction(actionTicket({ kimDirective: directive, kimApproval: undefined }));
  assert.ok(codes(noApproval).includes('NO_KIM_APPROVAL'));
  assert.ok(!codes(noApproval).includes('SELF_EXECUTABLE'));
  const pending = actionTicket({ kimDirective: directive }); pending.routes[0].status = 'todo';
  assert.ok(codes(checkAction(pending)).includes('ROUTE_NO_EVIDENCE'));
});

test('I23c：取り消しに続く新しい依頼は1件。取り消しだけなら0件', () => {
  const text = incident23('I23c');
  assert.equal(detectAsks(text).hard.length, 1);
  assert.deepEqual(codes(validateAsk({ text, chatID: CHAT, now: NOW, env: {} })), ['NO_TICKET']);
  for (const text of ['お願いする形を取り消します', '入稿はふわ側で行います', '早川さんに入稿をお願いする形を取り消しました', '早川さんに入稿をお願いできますかという依頼は不要です']) {
    assert.equal(detectAsks(text).hard.length, 0, text);
  }
  for (const text of ['入稿の依頼は不要ですので、住所を教えてください', '住所を教えてください、入稿のお願いを取り消します', '入稿のお願いを取り消しましたが、住所を共有いただけると助かります']) {
    assert.equal(detectAsks(text).hard.length, 1, text);
  }
});

test('I23n・I23n4：本人アドレス送信・電話は通常のチケットと承認が必要', () => {
  for (const id of ['I23n', 'I23n4']) {
    const text = incident23(id);
    const check = tickets => validateAsk({ text, chatID: CHAT, tickets, now: NOW, env: {}, isInternalChat: () => false });
    assert.deepEqual(codes(check([])), ['NO_TICKET'], id);
    const tickets = detectAsks(text).hard.map(ask => goodTicket(ask, id, {
      recipient: '早川さん',
      kimDirective: { quote: 'それから小川さんあてのメールを作って早川さんに送ってもらってください', at: NOW.toISOString() },
    }, text));
    assert.equal(check(tickets).decision, 'pass', id);
    tickets[0].kimApproval = undefined;
    assert.deepEqual(codes(check(tickets)), ['NO_KIM_APPROVAL'], id);
  }
  for (const id of ['I23n2', 'I23n3']) assert.equal(validateAsk({ text: incident23(id), chatID: CHAT, now: NOW, env: {} }).decision, 'pass', id);
});

test('事故23：送信入口は承認だけの入稿依頼を止め、実行失敗の証跡つきだけ転送する', async t => {
  const now = new Date();
  const ticket = goodTicket(detectAsks(actionText).hard[0], 'I23-gateway', { recipient: '早川さん' }, actionText, now);
  const attempted = structuredClone(ticket); attempted.id = 'I23-gateway-failed';
  Object.assign(attempted.routes.find(item => item.route === 'browser'), { status: 'failed', evidence: '注文サイトで入稿を実行したがHTTP 403で拒否された' });
  await withGateway(t, [ticket, attempted], async ({ base, calls }) => {
    const send = item => fetch(`${base}/v1/chats/${encodeURIComponent(CHAT)}/messages`, {
      method: 'POST', headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json', 'X-Human-Ask-Ticket': item.id },
      body: JSON.stringify({ text: actionText }),
    });
    const blocked = await send(ticket);
    assert.equal(blocked.status, 403);
    assert.match(await blocked.text(), /SELF_EXECUTABLE/);
    assert.equal(calls.length, 0);
    assert.equal((await send(attempted)).status, 200);
    assert.equal(calls.filter(call => call.init?.method === 'POST').length, 1);
  });
});

test('承認文と依頼本文はどちらに注記があっても一致し、ほかの変更は拒否する', () => {
  const annotated = F1 + '\n※AIが作成しております。';
  const check = (text, approvedText) => {
    const tickets = asks.map((ask, index) => goodTicket(ask, 'note-' + index, {}, approvedText));
    return validateAsk({ text, chatID: CHAT, tickets, routesConfig, now: NOW, env: {} });
  };
  assert.equal(check(F1, annotated).decision, 'pass');
  assert.equal(check(annotated, F1).decision, 'pass');
  assert.ok(codes(check(F1 + '。', annotated)).includes('NO_KIM_APPROVAL'));
});
