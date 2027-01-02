import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyApproval, readback, readChat, getMessageById, extractBodyFromShown, decide, transition, findLedgerApproval, findLedgerApprovalByBody, buildKimPost, buildExecutorOrder, buildFuwaOutbox, contentMatch, extractExcerpts, resolveAddress, matchChat, normalizeSubject, recipientNameTokens, isInternalRecipient, supersedeRelated } from './send-ledger.mjs';
import { cfg, clock, scenario, approved } from '../test-fixtures/send-ledger/helpers.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../send-ledger.mjs';
import { loadConfig as loadReserveConfig } from './send-ledger-reserve.mjs';

test('台帳と予約の写しはメールだけ。社外のTo・Cc・Bccが混ざれば許可しない', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-snapshot-'));
  const file = path.join(dir, 'snapshot.json');
  const original = process.env.ORGIAST_INTERNAL_PEOPLE_FILE;
  process.env.ORGIAST_INTERNAL_PEOPLE_FILE = file;
  t.after(() => {
    if (original === undefined) delete process.env.ORGIAST_INTERNAL_PEOPLE_FILE;
    else process.env.ORGIAST_INTERNAL_PEOPLE_FILE = original;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const member = 'assistant1@example.net', other = 'assistant2@example.net';
  const day = age => new Date(Date.now() + 9 * 3600000 - age * 86400000).toISOString().slice(0, 10);
  const write = age => fs.writeFileSync(file, JSON.stringify({ version: 1, listUpdatedAt: day(age), emails: [member] }));
  write(1);
  for (const config of [loadConfig(), loadReserveConfig()]) {
    const check = patch => isInternalRecipient({ channel: 'mail', to: [member], ...patch }, config);
    assert.equal(check({}), true);
    assert.equal(check({ to: ['Fixture <ＡSSISTANT1@example.net>'] }), true);
    assert.equal(check({ channel: 'line' }), false);
    assert.equal(check({ channel: 'beeper' }), false);
    assert.equal(check({ to: [other] }), false);
    assert.equal(check({ to: [member, other] }), false);
    assert.equal(check({ cc: [other] }), false);
    assert.equal(check({ bcc: [other] }), false);
    assert.equal(check({ to: [member + '.invalid'] }), false);
  }
  write(41);
  assert.equal(isInternalRecipient({ channel: 'mail', to: [member] }, loadConfig()), false);
});

test('global chat readback finds an ambiguous destination using bounded excerpts, without granting approval', async () => {
  const body = '先の問い合わせを撤回し、改めて確定した条件をご案内します。\nこちらに書かれた日程で進めることを関係者にお伝えください。';
  for (const partial of [false, true]) {
    const s = await approved(scenario({ body }));
    const entry = { ...s.entry, channel: 'line', targetName: 'LINEグループ',
      ...(partial ? { status: 'needs_full_text', bodyText: '', excerpts: body.split('\n'), approval: { ...s.entry.approval, kind: 'summary_only', verifiedAt: null } } : {}) };
    s.deps.findChat = async () => null;
    const calls = [];
    s.deps.searchMessages = async (query, options) => {
      calls.push({ query, options });
      return { items: [{ id: 'actual', chatID: 'anonymous-target', isSender: true, at: clock('08:10'), text: body }] };
    };
    const result = await readback(entry, cfg, s.deps, clock('08:15'));
    assert.equal(result.status, 'sent_verified'); assert.equal(result.targetChatID, 'anonymous-target');
    assert.equal(result.sent.messageId, 'actual'); assert.equal(result.sent.method, partial ? 'excerpt' : 'content-80');
    assert.deepEqual(result.approval, entry.approval);
    assert(calls.length <= 2); assert(calls.every(c => [...c.query].length >= 20 && c.options.limit === 20));
  }
});

test('global search rejects approval copies, incoming, deleted, old, future, invalid and mismatched messages', async () => {
  const body = '新たに確定した展示の条件を関係者へ共有いたします。\n搬入と搬出の手配はこの日程に合わせて進めてください。';
  const s = await approved(scenario({ body }));
  const entry = { ...s.entry, channel: 'messenger' };
  const valid = { id: 'message', chatID: 'target', isSender: true, at: clock('08:00'), text: body };
  for (const change of [{ chatID: entry.approval.chatID }, { isSender: false, senderID: cfg.kimSenderIDs[0] }, { isDeleted: true },
    { at: clock('07:00') }, { at: clock('10:00') }, { at: 'invalid' }, { text: body.split('\n')[0] }, { chatID: '' }, { id: '' }]) {
    s.deps.searchMessages = async () => ({ items: [{ ...valid, ...change }] });
    assert.equal((await readback(entry, cfg, s.deps, clock('09:00'))).status, 'approved', JSON.stringify(change));
  }
  s.deps.findChat = async () => { throw Error('lookup unavailable'); };
  s.deps.searchMessages = async () => ({ items: [valid] });
  assert.equal((await readback(entry, cfg, s.deps, clock('09:00'))).status, 'sent_verified');
  s.deps.searchMessages = async () => { throw Error('search unavailable'); };
  assert.match((await readback(entry, cfg, s.deps, clock('09:00'))).lastReadbackError.message, /search unavailable/);
});

test('unknown subjects display a reply hint or an unconfirmed label', async () => {
  for (const value of ['不明（本文内に件名記載なし）', '不明', '未確認', '記載なし', '件名なし', 'N/A']) assert.equal(normalizeSubject(value), '');
  assert.equal(normalizeSubject('不明点の確認'), '不明点の確認');
  const { entry } = await approved();
  assert.match(buildKimPost({ ...entry, subject: '不明（本文内に件名記載なし）' }, 'unsent60', clock('09:00')), /件名：\（件名未確認\）/);
  assert.match(buildKimPost({ ...entry, subject: '', isThreadReply: true }, 'unsent60', clock('09:00')), /件名：\（既存スレッドへの返信\）/);
});

test('recipient words remove organization titles and merge only a later approved send into needs_full_text', async () => {
  assert.deepEqual(recipientNameTokens('丸山社長, 加藤'), ['丸山', '加藤']);
  assert.deepEqual(recipientNameTokens('株式会社ビッグ東北 代表取締役 丸山様、加藤様'), ['ビッグ東北', '丸山', '加藤']);
  assert.deepEqual(recipientNameTokens('川村さんグループ'), ['川村']);
  const s = await approved();
  const old = { ...structuredClone(s.entry), id: 'old', status: 'needs_full_text', toName: '丸山社長, 加藤', approval: { ...s.entry.approval, approvalAt: clock('07:00') } };
  const later = { ...structuredClone(s.entry), id: 'later', status: 'approved', toName: '株式会社ビッグ東北 代表取締役 丸山様、加藤様', approval: { ...s.entry.approval, approvalAt: clock('07:53') } };
  const approvedOld = { ...structuredClone(old), id: 'approved-old', status: 'approved' };
  const state = { ...s.state, items: { old, later, 'approved-old': approvedOld } };
  supersedeRelated(state, later, clock('08:00'));
  assert.equal(state.items.old.status, 'superseded'); assert.equal(state.items.old.evidence, later.id); assert.equal(state.items.old.statusReason, '同じ送信');
  assert.equal(state.items['approved-old'].status, 'approved');
});

test('internal recipients require all name words or all addresses to be internal', () => {
  assert.equal(isInternalRecipient({ toName: '佐藤さん' }, cfg), true);
  assert.equal(isInternalRecipient({ to: ['member@orgiast.jp'] }, cfg), true);
  assert.equal(isInternalRecipient({ to: ['masuda.orgiast@gmail.com'] }, cfg), true);
  assert.equal(isInternalRecipient({ toName: '川村さん、佐藤さん' }, cfg), false);
  assert.equal(isInternalRecipient({ to: ['member@orgiast.jp', 'customer@example.test'] }, cfg), false);
});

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
function pagedMessages(messages, calls) {
  return async (_chat, args) => {
    calls.count++;
    const offset = Number(args.cursor || 0), items = messages.slice(offset, offset + 20), next = offset + items.length;
    return { items, hasMore: next < messages.length, oldestCursor: String(next) };
  };
}
test('approval scan finds approval 250 messages back even when Beeper returns only 20 per page', async () => {
  const s = scenario(), now = clock('08:00'), messages = [];
  for (let i = 0; i < 300; i++) messages.push({ id: `noise-${i}`, chatID: 'fixture-chat', senderID: '@other',
    at: new Date(Date.parse(now) - i * 60000).toISOString(), text: `noise ${i}` });
  messages[250] = { ...s.messages[1], at: new Date(Date.parse(now) - 250 * 60000).toISOString() };
  messages[251] = { ...s.messages[0], at: new Date(Date.parse(now) - 251 * 60000).toISOString() };
  const calls = { count: 0 };
  s.deps.listMessages = pagedMessages(messages, calls);
  const result = await verifyApproval(s.input, cfg, s.deps, now);
  assert.equal(result.status, 'approved'); assert.equal(calls.count, 13);
});
test('approval scan stops after the page that crosses notBefore', async () => {
  const now = clock('08:00'), messages = Array.from({ length: 80 }, (_, i) => ({ id: `m-${i}`, chatID: 'fixture-chat',
    at: new Date(Date.parse(now) - i * 3600000).toISOString(), text: `message ${i}` }));
  const calls = { count: 0 };
  const rows = await readChat('fixture-chat', { listMessages: pagedMessages(messages, calls), maxPages: 200,
    notBefore: new Date(Date.parse(now) - 26 * 3600000).toISOString() });
  assert.equal(calls.count, 2); assert.equal(rows.scan.stopReason, 'notBefore'); assert.equal(rows.length, 40);
});
test('approval scan reports a distinct reason when the safety page limit is reached', async () => {
  const s = scenario(), now = clock('08:00'), messages = Array.from({ length: 100 }, (_, i) => ({ id: `m-${i}`,
    chatID: 'fixture-chat', at: new Date(Date.parse(now) - i * 60000).toISOString(), text: `message ${i}` }));
  const calls = { count: 0 };
  s.deps.listMessages = pagedMessages(messages, calls);
  const result = await verifyApproval(s.input, { ...cfg, scan: { ...cfg.scan, maxPagesForApproval: 2 } }, s.deps, now);
  assert.equal(result.ok, false); assert.equal(calls.count, 2);
  assert.match(result.reason, /^承認メッセージを有効期間内まで読み切れませんでした（読んだ件数 40・最古 \d{4}-/);
});
test('body-from-shown extracts one framed block without changing whitespace', () => {
  assert.equal(extractBodyFromShown('説明\n---\n A  B\nC\n---'), ' A  B\nC');
  assert.equal(extractBodyFromShown('【送信文面】\n本文\n【ここまで】'), '本文');
  assert.equal(extractBodyFromShown('---\n一\n---\n---\n二\n---'), null);
});
test('readback checks sent folder, actual recipients, date and core content; errors persist', async () => {
  const s = await approved(); let calls = [];
  s.deps.searchGmail = async args => { calls.push(args); if (args.user === cfg.mailboxes[0]) throw Error('403'); return { user: args.user, messages: [] }; };
  let e = await readback(s.entry, cfg, s.deps, clock('09:00'));
  assert.equal(e.status, 'approved'); assert.match(e.lastReadbackError.message, /403/); assert.match(calls[0].query, /in:sent to:customer@example.test after:/);
  const valid = { id: 'actual', to: s.entry.to, cc: [], subject: s.entry.subject, body: s.entry.bodyText, at: clock('08:30'), labels: ['SENT'] };
  for (const altered of [{ ...valid, labels: ['INBOX'] }, { ...valid, to: 'other@example.test' }, { ...valid, at: clock('06:00') }, { ...valid, body: '異なる文面です。' }]) {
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

test('content-80 ignores short/subject lines and allows signatures, but requires two matching core lines', () => {
  const lines = Array.from({ length: 5 }, (_, n) => `仕様の確認事項${n}につきまして、具体的なご案内をいたします。`);
  const expected = '件名：この件名は長くても照合対象には含めません\n短い行\n' + lines.join('\n');
  assert(contentMatch(expected, lines.slice(0, 4).join('\n') + '\n署名\n（このメールはAIが代理で送信しています）'));
  assert(!contentMatch(expected, lines.slice(0, 3).join('\n')));
  assert(!contentMatch('短文\n件名', '短文\n件名'));
  assert(!contentMatch(lines[0], lines[0]));
});

test('name-only approved mail stays full with addressPending, never becomes missing approval', async () => {
  const s = scenario(); s.input.to = []; s.input.toName = '架空商事 ご担当者様';
  s.messages[0].text = s.messages[0].text.replace('customer@example.test', s.input.toName);
  const result = await verifyApproval(s.input, cfg, s.deps, clock('08:00'));
  assert.equal(result.status, 'approved'); assert.equal(result.approval.kind, 'full'); assert.equal(result.addressPending, true);
});

test('sent readback accepts Re: signatures, To/Cc supersets, and group copies only in designated mailbox', async () => {
  const s = await approved();
  const mail = { id: 'actual-copy', at: clock('08:00'), to: 'customer@example.test, additional@example.test', cc: 'copy@example.test', from: 'group@orgiast.jp',
    labels: ['INBOX'], subject: 'Re: Fwd: ' + s.entry.subject, body: s.entry.bodyText + '\n署名\n（このメールはAIが代理で送信しています）' };
  s.deps.searchGmail = async ({ user, query }) => { if (user === 'seisaku-team@orgiast.jp') assert.match(query, /from:orgiast.jp/); return { messages: [mail] }; };
  assert.equal((await readback(s.entry, cfg, s.deps, clock('09:00'))).status, 'approved');
  const checked = await readback(s.entry, { ...cfg, mailboxes: ['seisaku-team@orgiast.jp'] }, s.deps, clock('09:00'));
  assert.equal(checked.sent.messageId, mail.id); assert.equal(checked.sent.method, 'content-80');
  mail.to = 'wrong@example.test';
  assert.equal((await readback(s.entry, { ...cfg, mailboxes: ['seisaku-team@orgiast.jp'] }, s.deps, clock('09:00'))).status, 'approved');
});

test('excerpt readback strips quotation marks, excludes Kim text, and is bounded to 48 hours', async () => {
  const s = await approved();
  const quote = 'こちらの追加仕様につきましては、今回ご案内しております金額の範囲内で対応させていただきます。';
  const entry = { ...s.entry, status: 'needs_full_text', bodyText: '', excerpts: extractExcerpts(`「${quote}」\n金さん自身が発言した長い文章は照合には利用しません。`, '金さん自身が発言した長い文章は照合には利用しません。'), approval: { ...s.entry.approval, kind: 'summary_only' } };
  assert.deepEqual(entry.excerpts, [quote]);
  s.deps.searchGmail = async () => ({ messages: [{ id: 'excerpt-mail', at: clock('08:00'), to: entry.to, labels: ['SENT'], body: quote }] });
  assert.equal((await readback(entry, cfg, s.deps, clock('09:00'))).sent.method, 'excerpt');
  s.deps.searchGmail = async () => ({ messages: [{ id: 'too-late', at: '2026-12-18T08:00:00+09:00', to: entry.to, labels: ['SENT'], body: quote }] });
  assert.equal((await readback(entry, cfg, s.deps, '2026-12-18T09:00:00+09:00')).status, 'needs_full_text');
});

test('address discovery uses matching drafts, preserves approval and refuses ambiguous recipients', async () => {
  const s = await approved(); s.entry.to = []; s.entry.addressPending = true;
  const draft = { id: 'draft-message', draftId: 'draft-id', at: clock('07:55'), to: 'known@example.test', cc: 'copy@example.test', threadId: 'thread', subject: 'Re: 件名', labels: ['DRAFT'], body: s.entry.bodyText };
  s.deps.searchGmail = async ({ query }) => { assert.match(query, /in:drafts OR in:sent OR from:orgiast.jp/); return { messages: [draft] }; };
  const resolved = await resolveAddress(s.entry, cfg, s.deps, clock('08:00'));
  assert.equal(resolved.addressPending, false); assert.deepEqual(resolved.to, ['known@example.test']);
  assert.equal(resolved.addressEvidence.draftId, 'draft-id'); assert.deepEqual(resolved.approval, s.entry.approval);
  assert.equal((await readback(resolved, cfg, { ...s.deps, searchGmail: async () => ({ messages: [draft] }) }, clock('08:00'))).status, 'approved');
  s.deps.searchGmail = async () => ({ messages: [draft, { ...draft, id: 'different', to: 'other@example.test' }] });
  assert.equal((await resolveAddress(s.entry, cfg, s.deps, clock('08:00'))).addressPending, true);
});

test('chat lookup requires unambiguous normalized title and reads outgoing AI excerpts', async () => {
  assert.equal(matchChat('架空さん', [{ chatID: 'one', title: '架空' }]).chatID, 'one');
  assert.equal(matchChat('架空', [{ title: '架空チーム' }, { title: '架空別チーム' }]), null);
  const s = await approved();
  const excerpt = 'お打ち合わせにつきまして、今回いただいた条件ですべて対応いたしますのでよろしくお願い申し上げます。';
  const entry = { ...s.entry, channel: 'line', status: 'needs_full_text', bodyText: '', excerpts: [excerpt], approval: { ...s.entry.approval, kind: 'summary_only' } };
  s.deps.findChat = async () => ({ chatID: 'target' });
  s.messages.push({ id: 'outgoing', chatID: 'target', senderID: '@muse_assistant_fixture', at: clock('08:00'), text: excerpt });
  const checked = await readback(entry, cfg, s.deps, clock('09:00'));
  assert.equal(checked.targetChatID, 'target'); assert.equal(checked.sent.method, 'excerpt');
});

test('chat full readback preserves the visible numbering of HTML ordered lists', async () => {
  const body = '1. こちらが最初の確認事項となります。\n2. こちらが次の確認事項となります。';
  const s = await approved(scenario({ body }));
  s.entry.channel = 'line'; s.entry.targetChatID = 'target';
  s.messages.push({ id: 'numbered', chatID: 'target', isSender: true, at: clock('08:00'), text: '<ol><li>こちらが最初の確認事項となります。</li><li>こちらが次の確認事項となります。</li></ol>' });
  assert.equal((await readback(s.entry, cfg, s.deps, clock('09:00'))).sent.method, 'content-80');
});

test('approval accepts displayed and legacy ordered lists only as complete bodies', async () => {
  const html = '<p>Please quote:</p><ol><li>Alpha item.</li><li>Beta item.</li></ol><p>Thank you.</p>';
  const numbered = 'Please quote:\n\n1. Alpha item.\n2. Beta item.\n\nThank you.';
  const legacy = 'Please quote:\nAlpha item.\nBeta item.\nThank you.';
  const s = scenario({ body: html });
  const verify = async bodyText => (await verifyApproval({ ...s.input, bodyText }, cfg, s.deps, clock('08:00'))).ok;
  for (const text of [s.messages[0].text, `---\n${html}\n---`]) {
    s.messages[0].text = text;
    assert.equal(await verify(numbered), true);
    assert.equal(await verify(numbered.replaceAll('\n\n', '\n')), true);
    assert.equal(await verify(legacy), true);
    assert.equal(await verify(numbered.replace(/^\d+\. /gm, '')), true);
    assert.equal(await verify(numbered + '\nExtra sentence.'), false);
    assert.equal(await verify('1. Alpha item.\n2. Beta item.'), false);
    assert.equal(extractBodyFromShown(text, s.input), numbered);
  }
  s.messages[0].text = 'ご担当者様\n' + html.replace('<ol>', '<ol start="3">');
  assert.equal(await verify('ご担当者様\n' + numbered.replace('1.', '3.').replace('2.', '4.')), true);
  assert.equal(await verify('ご担当者様\n' + numbered), false);
});

const rfqHtml = '<p><strong>文面1：SEG・ブース用（Milin、Lintel向け）</strong></p><p>Subject: RFQ - Booth</p>'
  + '<p>Dear Sir or Madam,</p><p>We are Orgiast Co., Ltd.</p><ol><li>SEG</li><li>Booth</li></ol>'
  + '<p>Best regards,</p><p>Kongyong Kim</p><p>Orgiast Co., Ltd., Osaka, Japan</p><p>seisaku-team@orgiast.jp</p>'
  + '<p>日本語訳（文面1）</p><p>件名：見積依頼 - ブース</p><p>ご担当者様</p>';
const rfqBody = 'Dear Sir or Madam,\nWe are Orgiast Co., Ltd.\n\n1. SEG\n2. Booth\n\nBest regards,\nKongyong Kim\nOrgiast Co., Ltd., Osaka, Japan\nseisaku-team@orgiast.jp';

async function verifyUnframed(text, bodyText) {
  const s = scenario();
  s.messages[0].text = text;
  return (await verifyApproval({ ...s.input, bodyText }, cfg, s.deps, clock('08:00'))).ok;
}

test('unframed HTML letter includes numbered items and signature before translation', async () => {
  assert.equal(await verifyUnframed(rfqHtml, rfqBody), true);
});
test('unframed letter rejects truncated body or signature', async () => {
  assert.equal(await verifyUnframed(rfqHtml, rfqBody.split('\n\nBest')[0]), false);
  assert.equal(await verifyUnframed(rfqHtml, rfqBody.slice(0, -3)), false);
});
test('unframed letter rejects an added sentence', async () => {
  assert.equal(await verifyUnframed(rfqHtml, rfqBody + '\nPlease reply today.'), false);
});
test('unframed letter rejects explanatory prose before the greeting', async () => {
  assert.equal(await verifyUnframed('説明を続けます\n'.repeat(4) + rfqBody, rfqBody), false);
  assert.equal(await verifyUnframed('This is only an excerpt.\n' + rfqBody, rfqBody), false);
});
test('unframed letter requires a greeting', async () => {
  const body = rfqBody.slice(rfqBody.indexOf('\n') + 1);
  assert.equal(await verifyUnframed(body, body), false);
});
test('unframed letters accept Japanese and To greetings with short headings', async () => {
  for (const greeting of ['ご担当者様', 'To Purchasing,']) {
    const body = greeting + '\nPlease quote.';
    assert.equal(await verifyUnframed('文面1\nブース用\n件名：見積\n' + body + '\n\nTranslation\n訳文', body), true);
    assert.equal(await verifyUnframed('x'.repeat(201) + '\n' + body, body), false);
  }
});
