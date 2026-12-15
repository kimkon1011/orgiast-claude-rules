import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyApproval, readback, getMessageById, extractBodyFromShown, decide, transition, findLedgerApproval, findLedgerApprovalByBody, buildKimPost, buildExecutorOrder, buildFuwaOutbox } from './send-ledger.mjs';
import { cfg, clock, scenario, approved } from '../test-fixtures/send-ledger/helpers.mjs';

test('approval requires exact body, real Kim sender, earlier AI show and same chat', async () => {
  const s = scenario();
  assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).status, 'approved');
  for (const mutate of [s => { s.input.bodyText += '。'; }, s => { s.messages[1].senderID = '@other'; },
    s => { s.messages[0].senderID = '@other'; }, s => { s.messages[0].at = clock('08:00'); },
    s => { s.messages[0].chatID = 'other-chat'; }, s => { s.messages[1].isDeleted = true; }]) {
    const bad = scenario(); mutate(bad);
    assert.equal((await verifyApproval(bad.input, cfg, bad.deps, clock('08:00'))).status, 'needs_full_text');
  }
});
test('approval never upgrades a subset, edit, summary or wrong recipient to full', async () => {
  for (const reply of ['外して送って', '修正して送って', 'はい？', 'AはBさん', '👍']) {
    const s = scenario({ reply });
    assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).ok, false);
  }
  const s = scenario(); s.input.bodyText = '展示日程は12月20日です。';
  assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).ok, false);
  s.input.to = ['wrong@example.test'];
  assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).ok, false);
});
test('standalone OK/hai only immediately after show; colloquial explicit send accepted', async () => {
  for (const reply of ['OK', 'はい', 'それでおくって']) {
    const s = scenario({ reply });
    assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).ok, true);
    if (reply !== 'それでおくって') {
      s.messages.push({ id: 'middle', chatID: 'fixture-chat', at: clock('07:40'), senderID: '@other', text: '別件' });
      assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).ok, false);
    }
  }
});
test('expired show-to-approval gap and later revocation block approval', async () => {
  const s = scenario(); s.messages[0].at = '2026-12-13T07:25:00+09:00';
  assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).ok, false);
  const later = scenario(); later.messages.push({ id: 'cancel', chatID: 'fixture-chat', at: clock('07:59'), senderID: cfg.kimSenderIDs[0], text: '送らないで' });
  assert.equal((await verifyApproval(later.input, cfg, later.deps, clock('08:00'))).ok, false);
});
test('getMessageById walks bounded cursor pages and stops repeated cursors', async () => {
  let calls = 0;
  const deps = { maxPages: 3, listMessages: async (_chat, args) => {
    calls++;
    return args.cursor ? { items: [{ id: 'old' }], hasMore: true, oldestCursor: 'c' } : { items: [{ id: 'new' }], hasMore: true, oldestCursor: 'c' };
  } };
  assert.equal((await getMessageById('chat', 'old', deps)).id, 'old'); assert.equal(calls, 2);
  calls = 0; assert.equal(await getMessageById('chat', 'absent', deps), null); assert.equal(calls, 2);
});
test('body-from-shown extracts one framed block without changing whitespace', () => {
  assert.equal(extractBodyFromShown('説明\n---\n A  B\nC\n---'), ' A  B\nC');
  assert.equal(extractBodyFromShown('【送信文面】\n本文\n【ここまで】'), '本文');
  assert.equal(extractBodyFromShown('---\n一\n---\n---\n二\n---'), null);
});
test('readback checks sent folder, actual recipients, date and full body; errors persist', async () => {
  const s = await approved(); let calls = [];
  s.deps.searchGmail = async args => { calls.push(args); if (args.user === cfg.mailboxes[0]) throw Error('403'); return { user: args.user, messages: [] }; };
  let e = await readback(s.entry, cfg, s.deps, clock('09:00'));
  assert.equal(e.status, 'approved'); assert.match(e.lastReadbackError.message, /403/); assert.match(calls[0].query, /in:sent to:customer@example.test after:/);
  const valid = { id: 'actual', to: s.entry.to, cc: [], subject: s.entry.subject, body: s.entry.bodyText, at: clock('08:30'), labels: ['SENT'] };
  for (const altered of [{ ...valid, labels: ['INBOX'] }, { ...valid, to: 'other@example.test' }, { ...valid, at: clock('06:00') }, { ...valid, body: valid.body + '追加' }]) {
    s.deps.searchGmail = async () => ({ messages: [altered] });
    assert.equal((await readback(s.entry, cfg, s.deps, clock('09:00'))).status, 'approved');
  }
  s.deps.searchGmail = async ({ user }) => ({ user, messages: [valid] });
  e = await readback(s.entry, cfg, s.deps, clock('09:00')); assert.equal(e.status, 'sent_verified'); assert.equal(e.sent.messageId, 'actual');
});
test('chat readback requires outgoing matching target chat and exact text', async () => {
  const s = await approved(); const entry = { ...s.entry, channel: 'line', targetChatID: 'target' };
  s.messages.push({ id: 'sent-chat', chatID: 'target', isSender: false, text: entry.bodyText, at: clock('08:00') });
  assert.equal((await readback(entry, cfg, s.deps, clock('09:00'))).status, 'approved');
  s.messages.at(-1).isSender = true;
  assert.equal((await readback(entry, cfg, s.deps, clock('09:00'))).status, 'sent_verified');
});
test('decide is pure, transfers stalled approved to initial executor and blocked to next', async () => {
  const { entry } = await approved(); const original = structuredClone(entry);
  assert.deepEqual(decide(clock('08:23'), entry, cfg), [{ type: 'transfer', target: '014', cause: 'stall' }]);
  assert.deepEqual(entry, original);
  const blocked = transition(entry, 'blocked', '停止', clock('08:00'));
  const actions = decide(clock('08:00'), blocked, cfg);
  assert.equal(actions[0].target, 'fuwa'); assert(actions.some(a => a.type === 'inbox')); assert(actions.some(a => a.stage === 'blocked' && a.type === 'post'));
});
test('quiet hours defer chat, not inbox, and respect actual recent Kim activity', async () => {
  const { entry } = await approved(scenario({ time: '22:12', shownAt: '22:10' }), clock('22:15'));
  const blocked = transition(entry, 'blocked', '停止', clock('23:30'));
  assert(!decide(clock('23:30'), blocked, cfg).some(a => a.type === 'post'));
  assert(decide(clock('23:30'), blocked, cfg).some(a => a.type === 'inbox'));
  assert(decide(clock('23:30'), { ...blocked, lastKimAt: clock('23:00') }, cfg).some(a => a.type === 'post'));
  assert(decide('2026-12-16T07:00:00+09:00', blocked, cfg).some(a => a.type === 'post'));
});
test('notification cap and terminal entries suppress all later notifications', async () => {
  const { entry } = await approved();
  entry.kimNotices = Array.from({ length: 3 }, () => ({ at: clock('08:53'), stage: 'unsent60', result: 'posted' }));
  assert(!decide(clock('15:00'), entry, cfg).some(a => a.type === 'post'));
  for (const status of ['sent_verified', 'superseded', 'withdrawn']) assert.deepEqual(decide(clock('15:00'), { ...entry, status }, cfg), []);
});
test('gate lookup is single-use and binds complete recipient sets and body hash', async () => {
  const s = await approved();
  assert(findLedgerApproval({ ledger: s.state, entryId: s.entry.id }));
  assert(findLedgerApprovalByBody({ ledger: s.state, to: s.entry.to, bodyHash: s.entry.bodyHash }));
  assert.equal(findLedgerApprovalByBody({ ledger: s.state, to: [...s.entry.to, 'extra@example.test'], bodyHash: s.entry.bodyHash }), null);
  for (const status of ['blocked', 'sent_verified', 'sent_unverified', 'executing']) {
    s.entry.status = status; assert.equal(findLedgerApproval({ ledger: s.state, entryId: s.entry.id }), null);
  }
  s.entry.status = 'approved'; s.entry.sendAttemptAt = clock('08:00'); assert.equal(findLedgerApproval({ ledger: s.state, entryId: s.entry.id }), null);
});
test('notification and delegation builders include evidence and one order ID', async () => {
  const { entry } = await approved();
  entry.escalations.push({ at: clock('08:00'), target: 'fuwa' }); entry.blockCode = 'SENDER_NOT_DELEGATED';
  const text = buildKimPost(entry, 'blocked', clock('08:00'));
  assert.equal(text, buildKimPost(entry, 'blocked', clock('08:00'))); assert.match(text, /ふわへ振り替えました/); assert.match(text, /判断が要る1点/);
  assert.equal(buildExecutorOrder(entry, '014', clock('08:00')).match(/指示ID:/g).length, 1);
  assert.match(buildExecutorOrder(entry, '014', clock('08:00')), /^## 指示 [^\n]+\n指示ID:/);
  assert.match(buildFuwaOutbox(entry, clock('08:00')), /送れなければグロボへ回す/);
});
