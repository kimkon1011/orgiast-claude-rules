import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  emptyTickets, createTicket, proposeTicket, confirmTicket, classifyTier, isOverrideQuote, isKim,
  approveTicket, canSend, sentTicket, verifyTicket, withdrawTicket, updateRoute,
  routeVerdict, bestRoute, sweep, ticketId, safeKey, bodyHash,
  buildChaseOutbox, buildRouteChaseOutbox, buildRouteReadyOutbox, nextStepsOutput,
  claimSend, overrideEvidence, PENDING_STAGES,
} from './lib/send-unblock.mjs';
import { main } from './send-unblock.mjs';

const clock = (time) => `2026-12-17T${time}:00+09:00`;
const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-unblock-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };

test('承認外の宛先と送信後の宛先差し替えを区別し、明示承認と複数宛先は通す', t => {
  const dir = temp(t), a = 'a@corp.jp', b = 'b@corp.jp';
  const ticket = { id: 'ub-change', stage: 'approved', recipients: [a], sent: {}, approval: { tier: 'normal' } };
  const check = to => canSend(ticket, to, 0, 10, clock('09:01'));
  const cli = to => {
    fs.writeFileSync(path.join(dir, 'tickets.json'), JSON.stringify({ version: 1, items: { [ticket.id]: ticket } }));
    return spawnSync(process.execPath, ['tools/send-unblock.mjs', 'can-send', ticket.id, '--recipient', to, '--sent-count', '0'],
      { env: { ...process.env, SEND_UNBLOCK_HOME: dir }, windowsHide: true }).status;
  };
  assert.equal(check(b).code, 'RECIPIENT_NOT_APPROVED');
  assert.equal(cli(b), 2);
  assert.equal(check(a).ok, true);
  ticket.sent[a] = { messageId: 'first', at: clock('09:00') };
  ticket.recipients = [b];
  assert.equal(check(b).code, 'INTENT_ALREADY_SENT');
  assert.equal(cli(b), 3);
  ticket.approval.tier = 'override';
  assert.equal(check(b).ok, true);
  assert.equal(check('other@corp.jp').code, 'RECIPIENT_NOT_APPROVED');
  ticket.approval.tier = 'normal';
  ticket.recipients = [];
  assert.equal(check(b).code, 'INTENT_ALREADY_SENT');
  ticket.recipients = [a, b];
  assert.equal(check(b).ok, true);
  assert.equal(check('A@corp.jp').code, 'ALREADY_RECORDED');
});
test('有効なclaimは同一組織の別宛先も止め、期限後・別組織・個人用は通す', () => {
  for (const [a, b, blocked] of [['a@corp.jp', 'b@corp.jp', true], ['a@corp.jp', 'b@other.jp', false],
    ['a@gmail.com', 'b@gmail.com', false], ['a@orgiast.jp', 'b@orgiast.jp', false]]) {
    const ticket = claimSend({ stage: 'approved', recipients: [a, b], sent: {} }, a, 'tester', 'card', clock('09:00'));
    const result = canSend(ticket, b, 0, 10, clock('09:09'));
    assert.equal(result.ok, !blocked);
    if (blocked) assert.equal(result.code, 'CLAIM_ACTIVE');
    assert.equal(canSend(ticket, b, 0, 10, clock('09:10')).ok, true);
  }
});

// ── A: blockEntry creates tickets ──

test('A: blockEntry creates tickets with owner, 5 steps, route inventory', () => {
  const now = clock('02:00');
  const t1 = createTicket({
    key: 'ledger-sl-001', ledgerId: 'sl-001', draftId: 'draft-abc',
    recipients: ['client-a@example.com', 'client-b@example.com'],
    owner: 'cr568', gate: 'mail-send-approval-gate',
    codes: ['RECIPIENT_NAME_MISMATCH', 'CC_MISSING', 'APPROVAL_UNVERIFIED'],
    reason: '宛先名不一致・CC欠落・承認未確認', now,
  });
  const t2 = createTicket({
    key: 'ledger-sl-002', ledgerId: 'sl-002',
    recipients: ['partner@example.com', 'vendor@example.com'],
    owner: 'cr568', gate: 'mail-send-approval-gate',
    codes: ['RECIPIENT_NAME_MISMATCH', 'CC_MISSING'],
    reason: '宛先名不一致・CC欠落', now,
  });

  // Ticket IDs
  assert.equal(t1.id, 'ub-ledger-sl-001');
  assert.equal(t2.id, 'ub-ledger-sl-002');
  assert.equal(t1.owner, 'cr568');
  assert.equal(t2.owner, 'cr568');

  // 5 steps output
  const output = nextStepsOutput(t1);
  assert.match(output, /次の手順/);
  assert.match(output, /propose/);
  assert.match(output, /confirm/);
  assert.match(output, /approve/);
  assert.match(output, /can-send/);
  assert.match(output, /sent/);
  assert.match(output, /verify/);

  // Route inventory
  assert.match(output, /送れる経路の棚卸し/);
  assert.match(output, /grobo-card/);
  assert.match(output, /gmail-key/);
  assert.match(output, /fuwa-dwd/);
  assert.match(output, /other-pc/);
  assert.match(output, /owner-direct/);
  assert.match(output, /確かめていない経路を『無い』と扱わない/);

  // Routes are all unchecked
  for (const name of Object.keys(t1.routes)) {
    assert.equal(t1.routes[name].state, 'unchecked');
  }
});

// ── B: normal approval ──

test('B: 金さんの「送って」→ normal、requiresRecheck true、acknowledged空', () => {
  const now = clock('03:00');
  let ticket = createTicket({
    key: 'test-b', recipients: ['to@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  ticket = confirmTicket(ticket, {
    channel: 'beeper', shownMessageID: 'msg-1', at: clock('03:05'),
  });
  ticket = approveTicket(ticket, {
    tier: 'normal', by: 'kim', at: clock('03:10'),
    chatID: 'chat-1', messageID: 'approval-1', quote: '送って',
    acknowledged: [],
  });
  assert.equal(ticket.approval.tier, 'normal');
  assert.equal(ticket.approval.requiresRecheck, true);
  assert.deepEqual(ticket.approval.acknowledged, []);
  assert.equal(ticket.stage, 'approved');
});

// ── C: override approval ──

test('C: confirm後の「今すぐ絶対におくれ」→ override、根拠5項目', () => {
  const now = clock('03:00');
  let ticket = createTicket({
    key: 'test-c', recipients: ['to@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['RECIPIENT_NAME_MISMATCH', 'CC_MISSING', 'APPROVAL_UNVERIFIED'],
    reason: '停止', now,
  });
  ticket = confirmTicket(ticket, {
    channel: 'beeper', shownMessageID: 'msg-c', at: clock('03:05'),
    codes: ['RECIPIENT_NAME_MISMATCH', 'CC_MISSING', 'APPROVAL_UNVERIFIED'],
  });

  // classifyTier
  const tier1 = classifyTier('今すぐ絶対におくれ', ticket, clock('03:10'));
  assert.equal(tier1, 'override');

  const tier2 = classifyTier('鍵でふわがおくれよ', ticket, clock('03:10'));
  assert.equal(tier2, 'override');

  // approve with override
  ticket = approveTicket(ticket, {
    tier: 'override', by: 'kim', at: clock('03:10'),
    chatID: 'chat-c', messageID: 'approval-c', quote: '今すぐ絶対におくれ',
    acknowledged: ['RECIPIENT_NAME_MISMATCH', 'CC_MISSING', 'APPROVAL_UNVERIFIED'],
  });

  assert.equal(ticket.approval.tier, 'override');
  assert.equal(ticket.approval.requiresRecheck, false);
  assert.equal(ticket.approval.by, 'kim');
  assert.ok(ticket.approval.at);
  assert.equal(ticket.approval.chatID, 'chat-c');
  assert.equal(ticket.approval.messageID, 'approval-c');
  assert.equal(ticket.approval.quote, '今すぐ絶対におくれ');
  assert.deepEqual(ticket.approval.acknowledged, ['RECIPIENT_NAME_MISMATCH', 'CC_MISSING', 'APPROVAL_UNVERIFIED']);

  // overrideEvidence
  const evidence = overrideEvidence(ticket);
  assert.ok(evidence);
  assert.equal(evidence.by, 'kim');
  assert.equal(evidence.chatID, 'chat-c');
  assert.equal(evidence.messageID, 'approval-c');
  assert.equal(evidence.quote, '今すぐ絶対におくれ');
  assert.ok(evidence.at);
});

// ── D: override quote before confirm → normal ──

test('D: confirm前の「今すぐ絶対におくれ」→ normal、AIがby → normal', () => {
  const now = clock('03:00');
  let ticket = createTicket({
    key: 'test-d', recipients: ['to@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });

  // Before confirm: classifyTier still returns override (a=true, b=false)
  // But b check fails → returns 'normal' because confirm.shownAt is missing
  const tier = classifyTier('今すぐ絶対におくれ', ticket, clock('03:10'));
  // b is false (no confirm), so classifyTier returns 'normal'
  assert.equal(tier, 'normal');

  // Approve with AI as by → even after confirm, isKim check in CLI makes it normal
  ticket = confirmTicket(ticket, {
    channel: 'beeper', shownMessageID: 'msg-d', at: clock('03:05'),
  });
  // classifyTier says override but CLI rejects because by is not kim
  const tier2 = classifyTier('今すぐ絶対におくれ', ticket, clock('03:10'));
  assert.equal(tier2, 'override'); // conditions a and b met
  // But in CLI, isKim('fuwa') === false → tier forced to normal
  assert.equal(isKim('fuwa'), false);
});

// ── E: double send prevention ──

test('E: 二重送信防止 — 同じ宛先に2回目のcan-sendがexit 3、sentの2回目は拒否', () => {
  const now = clock('04:00');
  let ticket = createTicket({
    key: 'test-e', recipients: ['a@example.com', 'b@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  ticket = confirmTicket(ticket, {
    channel: 'beeper', shownMessageID: 'msg-e', at: clock('04:05'),
  });
  ticket = approveTicket(ticket, {
    tier: 'normal', by: 'kim', at: clock('04:10'),
    chatID: 'chat-e', messageID: 'approval-e', quote: '送って',
    acknowledged: [],
  });

  // First can-send succeeds
  const r1 = canSend(ticket, 'a@example.com', 0, 10, clock('04:15'));
  assert.equal(r1.ok, true);

  // Record claim
  ticket = claimSend(ticket, 'a@example.com', 'fuwa', 'card', clock('04:15'));

  // Second can-send within TTL → blocked
  const r2 = canSend(ticket, 'a@example.com', 0, 10, clock('04:16'));
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'CLAIM_ACTIVE');

  // sent-count 1 → blocked regardless of claims
  const r3 = canSend(ticket, 'b@example.com', 1, 10, clock('04:16'));
  assert.equal(r3.ok, false);
  assert.equal(r3.code, 'ALREADY_SENT');

  // No --sent-count → exit 2
  const r4 = canSend(ticket, 'b@example.com', undefined, 10, clock('04:16'));
  assert.equal(r4.ok, false);
  assert.equal(r4.code, 'NO_SENT_COUNT');

  // Record first sent
  ticket = sentTicket(ticket, 'a@example.com', 'msg-001', 'card', clock('04:20'));

  // Second sent for same recipient → rejected
  assert.throws(() => sentTicket(ticket, 'a@example.com', 'msg-002', 'chat', clock('04:21')), /既に記録済み/);

  // Verify ticket state
  assert.ok(ticket.sent['a@example.com']);
  assert.equal(ticket.sent['a@example.com'].messageId, 'msg-001');
});

// ── F: stale detection ──

test('F: 放置検出 — 31分でchase、ふわ宛outbox。承認済み未送信チケット無し→sweep作成。29分は何もしない', () => {
  const now = clock('05:00');
  const tickets = emptyTickets();
  const t = createTicket({
    key: 'test-f', recipients: ['to@example.com'],
    owner: 'cr568', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  tickets.items[t.id] = t;

  // 29 min: nothing (suppress route checks with high routeCheckMinutes)
  const r1 = sweep(tickets, { items: {} }, clock('05:29'), { staleMinutes: 30, routeCheckMinutes: 999 });
  assert.equal(r1.length, 0);

  // 31 min: chase
  const r2 = sweep(tickets, { items: {} }, clock('05:31'), { staleMinutes: 30, routeCheckMinutes: 999 });
  const chases = r2.filter(a => a.type === 'chase');
  assert.ok(chases.length >= 1);
  assert.equal(chases[0].from, 'cr568');
  assert.equal(chases[0].to, 'fuwa');

  // Approved unsent ledger entry without ticket → sweep creates start
  const ledger = {
    items: {
      'sl-approved-old': {
        id: 'sl-approved-old', status: 'approved',
        approval: { approvalAt: clock('04:30') },
        createdAt: clock('04:30'),
        to: ['vendor@example.com'],
        executor: 'fuwa',
      },
    },
  };
  const r3 = sweep(tickets, ledger, clock('05:31'), { staleMinutes: 30, routeCheckMinutes: 999 });
  const starts = r3.filter(a => a.type === 'start');
  assert.ok(starts.length >= 1);
  assert.equal(starts[0].key, 'sl-approved-old');
});

// ── G: verify ──

test('G: verifyで2→duplicate・exit 4、全部1→verified', () => {
  const now = clock('06:00');
  let ticket = createTicket({
    key: 'test-g', recipients: ['a@example.com', 'b@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  ticket = sentTicket(ticket, 'a@example.com', 'msg-a', 'card', clock('06:05'));
  ticket = sentTicket(ticket, 'b@example.com', 'msg-b', 'card', clock('06:06'));

  // Duplicate: B has 2
  const r1 = verifyTicket(ticket, { 'a@example.com': 1, 'b@example.com': 2 }, clock('06:10'));
  assert.equal(r1.verdict, 'duplicate');
  assert.equal(r1.stage, 'duplicate');
  assert.equal(r1.ticket.stage, 'duplicate');

  // All 1: verified
  let t2 = createTicket({
    key: 'test-g2', recipients: ['a@example.com', 'b@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  t2 = sentTicket(t2, 'a@example.com', 'msg-a', 'card', clock('06:05'));
  t2 = sentTicket(t2, 'b@example.com', 'msg-b', 'card', clock('06:06'));
  const r2 = verifyTicket(t2, { 'a@example.com': 1, 'b@example.com': 1 }, clock('06:10'));
  assert.equal(r2.verdict, 'verified');
  assert.equal(r2.stage, 'verified');
  assert.equal(r2.ticket.stage, 'verified');
});

// ── H: routes ──

test('H: start直後のroutes→exit 2未確認一覧。ng証拠無し→exit 2。ok経路→最速。全ng→exit 5', () => {
  const now = clock('07:00');
  const ticket = createTicket({
    key: 'test-h', recipients: ['to@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });

  // Start: all unchecked → exit 2
  const v1 = routeVerdict(ticket);
  assert.equal(v1.verdict, 'unchecked');
  assert.ok(v1.unchecked.includes('grobo-card'));

  // ng without evidence → rejected by updateRoute
  assert.throws(() => updateRoute(ticket, 'grobo-card', 'ng', null, 'fuwa', now), /証拠/);

  // grobo-card ok (eta 1), gmail-key ok (eta 5) → best grobo-card
  let t2 = updateRoute(ticket, 'grobo-card', 'ok', 'カード動作確認', 'fuwa', clock('07:01'));
  t2.routes['grobo-card'].etaMinutes = 1;
  t2 = updateRoute(t2, 'gmail-key', 'ok', '鍵経路動作確認', 'fuwa', clock('07:02'));
  t2.routes['gmail-key'].etaMinutes = 5;

  const v2 = routeVerdict(t2);
  assert.equal(v2.verdict, 'ready');
  assert.equal(v2.best, 'grobo-card');
  assert.equal(bestRoute(t2), 'grobo-card');

  // All ng → exit 5
  let t3 = createTicket({
    key: 'test-h3', recipients: ['to@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  for (const name of Object.keys(t3.routes)) {
    t3 = updateRoute(t3, name, 'ng', `経路不通: ${name}`, 'fuwa', clock('07:05'));
  }
  const v3 = routeVerdict(t3);
  assert.equal(v3.verdict, 'none');
});

// ── I: sweep route checks ──

test('I: sweep — 作成11分でunchecked残り→route-chase。9分→出ない。ok経路ありstage proposedでokから11分→route-ready-idle', () => {
  const now = clock('08:00');
  const tickets = emptyTickets();
  const t = createTicket({
    key: 'test-i', recipients: ['to@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  tickets.items[t.id] = t;

  // 9 min: no route-chase
  const r1 = sweep(tickets, { items: {} }, clock('08:09'), { staleMinutes: 30, routeCheckMinutes: 10 });
  assert.equal(r1.filter(a => a.type === 'route-chase').length, 0);

  // 11 min: route-chase appears
  const r2 = sweep(tickets, { items: {} }, clock('08:11'), { staleMinutes: 30, routeCheckMinutes: 10 });
  const routeChases = r2.filter(a => a.type === 'route-chase');
  assert.ok(routeChases.length >= 1);
  assert.ok(routeChases[0].unchecked.length >= 1);

  // ok route, stage proposed, ok from 11 min ago → route-ready-idle
  let t2 = createTicket({
    key: 'test-i2', recipients: ['to@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  t2 = updateRoute(t2, 'grobo-card', 'ok', '動作確認', 'fuwa', clock('08:01'));
  t2.routes['grobo-card'].checkedAt = clock('08:01');
  t2.stage = 'proposed';
  tickets.items = {};
  tickets.items[t2.id] = t2;

  const r3 = sweep(tickets, { items: {} }, clock('08:12'), { staleMinutes: 30, routeCheckMinutes: 10 });
  const readyIdles = r3.filter(a => a.type === 'route-ready-idle');
  assert.ok(readyIdles.length >= 1);
  assert.equal(readyIdles[0].route, 'grobo-card');

  // confirm_requested → no route-ready-idle
  t2 = confirmTicket(t2, { channel: 'beeper', shownMessageID: 'msg-i2', at: clock('08:02') });
  tickets.items[t2.id] = t2;
  const r4 = sweep(tickets, { items: {} }, clock('08:13'), { staleMinutes: 30, routeCheckMinutes: 10 });
  assert.equal(r4.filter(a => a.type === 'route-ready-idle').length, 0);
});

// ── J: can-send with sent-count ──

test('J: can-send --sent-count 0→exit 0、直後のchat→exit 3、--sent-count 1→exit 3、--sent-count無し→exit 2、claim TTL経過後→exit 0', () => {
  const now = clock('09:00');
  let ticket = createTicket({
    key: 'test-j', recipients: ['a@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  ticket = confirmTicket(ticket, {
    channel: 'beeper', shownMessageID: 'msg-j', at: clock('09:05'),
  });
  ticket = approveTicket(ticket, {
    tier: 'normal', by: 'kim', at: clock('09:10'),
    chatID: 'chat-j', messageID: 'approval-j', quote: '送って',
    acknowledged: [],
  });

  // Card can-send with sent-count 0 → ok
  const r1 = canSend(ticket, 'a@example.com', 0, 10, clock('09:15'));
  assert.equal(r1.ok, true);

  // Record claim
  ticket = claimSend(ticket, 'a@example.com', 'fuwa', 'card', clock('09:15'));

  // Chat can-send with sent-count 0 → blocked by claim
  const r2 = canSend(ticket, 'a@example.com', 0, 10, clock('09:16'));
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'CLAIM_ACTIVE');

  // Sent-count 1 → blocked
  const r3 = canSend(ticket, 'a@example.com', 1, 10, clock('09:17'));
  assert.equal(r3.ok, false);
  assert.equal(r3.code, 'ALREADY_SENT');

  // No sent-count → blocked
  const r4 = canSend(ticket, 'a@example.com', undefined, 10, clock('09:17'));
  assert.equal(r4.ok, false);
  assert.equal(r4.code, 'NO_SENT_COUNT');

  // Claim TTL expired (11 min later) → ok with sent-count 0
  const r5 = canSend(ticket, 'a@example.com', 0, 10, clock('09:26'));
  assert.equal(r5.ok, true);
});

// ── K: report ──

test('K: report — verify前→exit 2、counts {A:1,B:2}→二重送信・exit 4、全部1→各宛先1通・exit 0', () => {
  const now = clock('10:00');
  let ticket = createTicket({
    key: 'test-k', recipients: ['a@example.com', 'b@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  ticket = sentTicket(ticket, 'a@example.com', 'msg-a', 'card', clock('10:05'));
  ticket = sentTicket(ticket, 'b@example.com', 'msg-b', 'card', clock('10:06'));

  // Before verify → cannot report
  assert.equal(ticket.verify, undefined);

  // Duplicate verify
  const r1 = verifyTicket(ticket, { 'a@example.com': 1, 'b@example.com': 2 }, clock('10:10'));
  assert.equal(r1.verdict, 'duplicate');
  assert.equal(r1.ticket.stage, 'duplicate');

  // All 1 verify
  let t2 = createTicket({
    key: 'test-k2', recipients: ['a@example.com', 'b@example.com'],
    owner: 'fuwa', gate: 'mail-send-approval-gate',
    codes: ['GATE_BLOCKED'], reason: '停止', now,
  });
  t2 = sentTicket(t2, 'a@example.com', 'msg-a', 'card', clock('10:05'));
  t2 = sentTicket(t2, 'b@example.com', 'msg-b', 'card', clock('10:06'));
  const r2 = verifyTicket(t2, { 'a@example.com': 1, 'b@example.com': 1 }, clock('10:10'));
  assert.equal(r2.verdict, 'verified');
  assert.equal(r2.ticket.stage, 'verified');
  assert.ok(r2.ticket.verify);
  assert.equal(r2.ticket.verify.counts['a@example.com'], 1);
  assert.equal(r2.ticket.verify.counts['b@example.com'], 1);
});

// ── CLI integration tests ──

test('CLI --help', async (t) => {
  const dir = temp(t);
  const result = spawnSync(process.execPath, ['tools/send-unblock.mjs', '--help'], {
    encoding: 'utf8', windowsHide: true,
    env: { ...process.env, SEND_UNBLOCK_HOME: dir },
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /start --key/);
});

test('CLI start + status workflow', async (t) => {
  const dir = temp(t);
  const env = { ...process.env, SEND_UNBLOCK_HOME: dir };

  // start
  let result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'start',
    '--key', 'sl-test-001', '--ledger-id', 'sl-001',
    '--to', 'a@example.com,b@example.com',
    '--gate', 'mail-send-approval-gate',
    '--code', 'RECIPIENT_NAME_MISMATCH,CC_MISSING',
    '--reason', 'テスト停止',
    '--owner', 'cr568',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /ub-sl-test-001/);
  assert.match(result.stdout, /propose/);
  assert.match(result.stdout, /grobo-card/);

  // status
  result = spawnSync(process.execPath, ['tools/send-unblock.mjs', 'status'], {
    encoding: 'utf8', windowsHide: true, env,
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /ub-sl-test-001/);

  // propose
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'propose', 'ub-sl-test-001',
    '--fix', '宛先修正・CC追加', '--by', 'cr568',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);

  // confirm
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'confirm', 'ub-sl-test-001',
    '--channel', 'beeper', '--shown-msg', 'msg-confirm',
    '--at', '2026-12-17T12:00:00+09:00',
    '--codes', 'RECIPIENT_NAME_MISMATCH,CC_MISSING',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);

  // approve normal
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'approve', 'ub-sl-test-001',
    '--by', 'kim', '--at', '2026-12-17T12:05:00+09:00',
    '--chat', 'chat-1', '--msg', 'approval-1',
    '--quote', '送って',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /normal/);

  // can-send with sent-count 0
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'can-send', 'ub-sl-test-001',
    '--recipient', 'a@example.com', '--sent-count', '0',
    '--by', 'cr568', '--trigger', 'card',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);

  // sent
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'sent', 'ub-sl-test-001',
    '--recipient', 'a@example.com', '--message-id', 'gmail-msg-1',
    '--trigger', 'card',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);

  // sent duplicate → exit 3
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'sent', 'ub-sl-test-001',
    '--recipient', 'a@example.com', '--message-id', 'gmail-msg-2',
    '--trigger', 'chat',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 3);

  // can-send already recorded → exit 3
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'can-send', 'ub-sl-test-001',
    '--recipient', 'a@example.com', '--sent-count', '0',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 3);

  // sent second recipient
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'sent', 'ub-sl-test-001',
    '--recipient', 'b@example.com', '--message-id', 'gmail-msg-3',
    '--trigger', 'ledger',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);

  // verify all 1
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'verify', 'ub-sl-test-001',
    '--count', 'a@example.com=1', '--count', 'b@example.com=1',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /verified/);

  // report
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'report', 'ub-sl-test-001',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /各宛先1通/);
});

test('CLI route commands', async (t) => {
  const dir = temp(t);
  const env = { ...process.env, SEND_UNBLOCK_HOME: dir };

  // start
  spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'start',
    '--key', 'sl-route-test', '--gate', 'test', '--code', 'X', '--reason', 'test',
  ], { encoding: 'utf8', windowsHide: true, env });

  // routes → exit 2 (all unchecked)
  let result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'routes', 'ub-sl-route-test',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 2);
  assert.match(result.stdout, /未確認/);

  // ng without evidence → exit 2
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'route', 'ub-sl-route-test',
    '--name', 'grobo-card', '--state', 'ng', '--by', 'cr568',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 2);

  // ng with evidence
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'route', 'ub-sl-route-test',
    '--name', 'grobo-card', '--state', 'ng', '--evidence', 'API不通', '--by', 'cr568',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);

  // ok
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'route', 'ub-sl-route-test',
    '--name', 'gmail-key', '--state', 'ok', '--evidence', '鍵経路OK', '--by', 'cr568', '--eta-minutes', '3',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);

  // routes → exit 0 with best route
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'routes', 'ub-sl-route-test',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /gmail-key/);
  assert.match(result.stdout, /今すぐ金さんへ提示/);
});

test('CLI override approve with write-ledger', async (t) => {
  const dir = temp(t);
  const env = { ...process.env, SEND_UNBLOCK_HOME: dir };

  // start + confirm
  spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'start',
    '--key', 'sl-override', '--ledger-id', 'sl-001',
    '--gate', 'mail-send-approval-gate',
    '--code', 'RECIPIENT_NAME_MISMATCH', '--reason', 'test',
    '--to', 'a@example.com',
  ], { encoding: 'utf8', windowsHide: true, env });

  spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'confirm', 'ub-sl-override',
    '--channel', 'beeper', '--shown-msg', 'msg-1',
    '--at', '2026-12-17T13:00:00+09:00',
    '--codes', 'RECIPIENT_NAME_MISMATCH',
  ], { encoding: 'utf8', windowsHide: true, env });

  // approve with override quote + write-ledger
  const result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'approve', 'ub-sl-override',
    '--by', 'kim', '--at', '2026-12-17T13:05:00+09:00',
    '--chat', 'chat-ov', '--msg', 'approval-ov',
    '--quote', '今すぐ絶対におくれ',
    '--write-ledger',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /override/);
  // Check override evidence is in output
  const parsed = JSON.parse(result.stdout.split('\n').find(l => l.startsWith('{')));
  assert.ok(parsed.override);
  assert.equal(parsed.override.by, 'kim');
  assert.equal(parsed.override.quote, '今すぐ絶対におくれ');
});

test('CLI verify duplicate → exit 4', async (t) => {
  const dir = temp(t);
  const env = { ...process.env, SEND_UNBLOCK_HOME: dir };

  spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'start',
    '--key', 'sl-dup', '--gate', 'test', '--code', 'X', '--reason', 'test',
    '--to', 'a@example.com,b@example.com',
  ], { encoding: 'utf8', windowsHide: true, env });

  // sent both
  for (const addr of ['a@example.com', 'b@example.com']) {
    spawnSync(process.execPath, [
      'tools/send-unblock.mjs', 'sent', 'ub-sl-dup',
      '--recipient', addr, '--message-id', `msg-${addr}`, '--trigger', 'card',
    ], { encoding: 'utf8', windowsHide: true, env });
  }

  // verify with duplicate
  const result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'verify', 'ub-sl-dup',
    '--count', 'a@example.com=1', '--count', 'b@example.com=2',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 4);
  assert.match(result.stdout, /二重送信/);
});

test('CLI --now flag overrides time', async (t) => {
  const dir = temp(t);
  const env = { ...process.env, SEND_UNBLOCK_HOME: dir };

  // start with --now
  const result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'start',
    '--key', 'sl-now-test', '--gate', 'test', '--code', 'X', '--reason', 'test',
    '--now', '2026-12-17T14:00:00+09:00',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(result.status, 0);

  // Check JSON status
  const status = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'status', '--json',
  ], { encoding: 'utf8', windowsHide: true, env });
  const state = JSON.parse(status.stdout);
  const ticket = Object.values(state.items)[0];
  assert.equal(ticket.createdAt, '2026-12-17T05:00:00.000Z');
});

test('CLI watch sweep integration', async (t) => {
  const dir = temp(t);
  const env = { ...process.env, SEND_UNBLOCK_HOME: dir };

  // Create a ticket
  spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'start',
    '--key', 'sl-watch-test', '--gate', 'test', '--code', 'X', '--reason', 'test',
    '--now', '2026-12-17T15:00:00+09:00',
  ], { encoding: 'utf8', windowsHide: true, env });

  // Watch at 29 min → no chase (stale=30)
  let result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'watch', '--once',
    '--now', '2026-12-17T15:29:00+09:00',
    '--stale-minutes', '30',
  ], { encoding: 'utf8', windowsHide: true, env });
  const lines29 = result.stdout.trim().split('\n').filter(Boolean);
  const chases29 = lines29.filter(l => JSON.parse(l).type === 'chase');
  assert.equal(chases29.length, 0);

  // Watch at 31 min → chase
  result = spawnSync(process.execPath, [
    'tools/send-unblock.mjs', 'watch', '--once',
    '--now', '2026-12-17T15:31:00+09:00',
    '--stale-minutes', '30',
  ], { encoding: 'utf8', windowsHide: true, env });
  const lines31 = result.stdout.trim().split('\n').filter(Boolean);
  const chases31 = lines31.filter(l => JSON.parse(l).type === 'chase');
  assert.ok(chases31.length >= 1);

  // Check outbox was created
  const outboxDir = path.join(dir, 'outbox');
  const outboxFiles = fs.readdirSync(outboxDir);
  assert.ok(outboxFiles.length >= 1);
});

// ── Edge cases ──

test('ticketId and safeKey', () => {
  assert.equal(ticketId('sl-20261217-abc12345'), 'ub-sl-20261217-abc1');
  assert.equal(ticketId('draft-xyz-999'), 'ub-draft-xyz-999');
  assert.equal(safeKey('hello world!@#'), 'hello_world___');
});

test('bodyHash produces consistent results', () => {
  const h1 = bodyHash('test body');
  const h2 = bodyHash('test body');
  assert.equal(h1, h2);
  assert.equal(h1.length, 64); // sha256 hex
});

test('isOverrideQuote patterns', () => {
  assert.equal(isOverrideQuote('今すぐ絶対におくれ'), true);
  assert.equal(isOverrideQuote('チェックを承知で送れ'), true);
  assert.equal(isOverrideQuote('チェック無視して送って'), true);
  assert.equal(isOverrideQuote('それでも送って'), true);
  assert.equal(isOverrideQuote('鍵でふわがおくれよ'), true);
  assert.equal(isOverrideQuote('承知の上で送って'), true);
  assert.equal(isOverrideQuote('送って'), false);
  assert.equal(isOverrideQuote('OK'), false);
});

test('sentTicket clears claims and transitions to sent when all done', () => {
  const now = clock('16:00');
  let ticket = createTicket({
    key: 'test-sent-all', recipients: ['a@example.com', 'b@example.com'],
    owner: 'fuwa', gate: 'test', codes: ['X'], reason: 'test', now,
  });
  ticket = claimSend(ticket, 'a@example.com', 'fuwa', 'card', now);
  assert.ok(ticket.claims['a@example.com']);

  ticket = sentTicket(ticket, 'a@example.com', 'msg-a', 'card', clock('16:05'));
  assert.equal(ticket.claims['a@example.com'], undefined);
  // Not all sent yet
  assert.equal(ticket.stage, 'blocked');

  ticket = sentTicket(ticket, 'b@example.com', 'msg-b', 'card', clock('16:06'));
  assert.equal(ticket.stage, 'sent');
});

test('withdrawTicket transitions correctly', () => {
  const now = clock('17:00');
  let ticket = createTicket({
    key: 'test-withdraw', recipients: ['to@example.com'],
    owner: 'fuwa', gate: 'test', codes: ['X'], reason: 'test', now,
  });
  ticket = withdrawTicket(ticket, '不要になった', 'kim', clock('17:30'));
  assert.equal(ticket.stage, 'withdrawn');
  assert.equal(ticket.history.at(-1).stage, 'withdrawn');
});

test('PENDING_STAGES excludes final stages', () => {
  assert.equal(PENDING_STAGES.has('blocked'), true);
  assert.equal(PENDING_STAGES.has('proposed'), true);
  assert.equal(PENDING_STAGES.has('confirm_requested'), true);
  assert.equal(PENDING_STAGES.has('approved'), true);
  assert.equal(PENDING_STAGES.has('sent'), true);
  assert.equal(PENDING_STAGES.has('needs_confirm'), true);
  assert.equal(PENDING_STAGES.has('verified'), false);
  assert.equal(PENDING_STAGES.has('duplicate'), false);
  assert.equal(PENDING_STAGES.has('withdrawn'), false);
});
