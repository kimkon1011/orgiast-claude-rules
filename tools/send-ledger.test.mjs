import { judge as judgeMail } from './mail-send-approval-gate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { registerApproval, executeEntry, blockEntry, watchOnce, autoIntake, resolveEntry, replay, withLedgerLock, loadLedger, writeAtomic, reserveApprovals, main, setAddress, escalate } from './send-ledger.mjs';
import { buildKimPost, itemsOf, emptyLedger, renderStatus } from './lib/send-ledger.mjs';
import { cfg, clock, scenario, approved } from './test-fixtures/send-ledger/helpers.mjs';
import { fromOrder } from './send-ledger.mjs';
import { parseOrder, verifyApproval } from './lib/send-ledger.mjs';
import { aiTextHash, readAiSendLogs } from './lib/ai-send-evidence.mjs';
import { checkKimOp } from './lib/kim-op-check.mjs';

const order = '承認チャット: fixture-chat\n全文提示: shown\n金さんの承認: approval\n経路: mail / 宛先: customer@example.test / CC: copy@example.test / 件名: 展示日程 / 差出人: sender@example.test / スレッド: thread';
test('from-order は台帳ID・4行・全角コロン・1行の複合項目を読む', () => {
  assert.deepEqual(parseOrder(' 送信台帳ID ： sl-example  '), { ok: true, id: 'sl-example' });
  const parsed = parseOrder(order.replaceAll(': ', '： ')); assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.input.approval, { chatID: 'fixture-chat', shownMessageID: 'shown', approvalMessageID: 'approval' });
  assert.deepEqual(parsed.input.to, ['customer@example.test']); assert.deepEqual(parsed.input.cc, ['copy@example.test']);
  assert.equal(parsed.input.subject, '展示日程'); assert.equal(parsed.input.from, 'sender@example.test'); assert.equal(parsed.input.threadId, 'thread');
  assert.equal(parseOrder(order.replaceAll('\n', ' / ')).input.channel, 'mail');
  assert.equal(parseOrder(order + '\n宛先: other@example.test').ok, false);
});
test('from-order 必須行不足は保存も照合もせず理由を返す', async () => {
  const s = scenario(), before = structuredClone(s.state);
  s.deps.listMessages = async () => assert.fail('照合しない');
  const result = await fromOrder(s.state, '承認チャット: fixture-chat', cfg, s.deps, clock('08:00'));
  assert.equal(result.ok, false); assert.match(result.reason, /全文提示・金さんの承認・経路・宛先/);
  assert.deepEqual(s.state, before); assert.equal(s.snapshots.length, 0); assert.equal(s.effects.length, 0);
});
test('from-order の新規登録と台帳IDの正規承認は dry-run approved、書込みなし', async () => {
  const s = scenario();
  const result = await fromOrder(s.state, order, cfg, s.deps, clock('08:00'), { dryRun: true, by: 'test' });
  assert.equal(result.status, 'approved'); assert.equal(result.ok, true); assert.equal(result.dryRun, true);
  assert.equal(s.effects.length, 0); assert.equal(s.snapshots.length, 0); assert.equal(itemsOf(s.state).length, 0);
  const a = await approved();
  const before = structuredClone(a.state);
  const existing = await fromOrder(a.state, `送信台帳ID: ${a.entry.id}`, cfg, a.deps, clock('08:00'), { dryRun: true });
  assert.equal(existing.status, 'approved'); assert.equal(existing.id, a.entry.id); assert.deepEqual(a.state, before);
});
test('from-order 承認失敗は送らず一度だけ振り替え、文面は操作チェックを通る', async () => {
  const s = scenario({ reply: 'AIが代理で送信しています。送って' });
  const result = await fromOrder(s.state, order, cfg, s.deps, clock('08:00'));
  assert.equal(result.ok, false); assert.equal(result.status, 'blocked'); assert.match(result.reason, /金さん本人/);
  assert(!s.effects.some(e => ['send', 'draft'].includes(e.type)));
  for (const type of ['write', 'post', 'inbox']) assert.equal(s.effects.filter(e => e.type === type).length, 1);
  for (const effect of s.effects) if (effect.text) assert.equal(checkKimOp(effect.text).ok, true, effect.text);
  assert.match(s.effects.find(e => e.type === 'write').text, /提示し直す/);
  await fromOrder(s.state, order, cfg, s.deps, clock('08:01'));
  assert.equal(s.effects.filter(e => e.type === 'post').length, 1);
});
test('AI署名・送信ID・本文ハッシュと120秒以内のログを承認から除く', async t => {
  const dir = temp(t), file = path.join(dir, 'send.jsonl');
  for (const row of [ { messageID: 'approval' },
    { chatID: 'fixture-chat', ts: clock('07:55'), textHash: aiTextHash('送って') } ]) {
    fs.writeFileSync(file, JSON.stringify(row) + '\n');
    const s = scenario();
    const verified = await verifyApproval(s.input, { ...cfg, aiSendLogs: [file] }, s.deps, clock('08:00'));
    assert.equal(verified.ok, false); assert.equal(verified.reason, '金さん本人の承認メッセージを確認できません');
  }
  for (const row of [ { chatID: 'other', ts: clock('07:53'), textHash: aiTextHash('送って') },
    { chatID: 'fixture-chat', ts: clock('07:56'), textHash: aiTextHash('送って') },
    { chatID: 'fixture-chat', ts: clock('07:53'), textHash: aiTextHash('違う本文') } ]) {
    fs.writeFileSync(file, JSON.stringify(row) + '\n'); const s = scenario();
    assert.equal((await verifyApproval(s.input, { ...cfg, aiSendLogs: [file] }, s.deps, clock('08:00'))).ok, true);
  }
  const s = scenario({ reply: '送って（AI代理送信）' });
  assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).reason, '金さん本人の承認メッセージを確認できません');
  assert.equal(aiTextHash('<p>送って</p>'), aiTextHash('\r\n送って\r\n'));
});
test('from-order のBeeper読取失敗・全文不足は送らず振り替える', async () => {
  for (const unavailable of [false, true]) {
    const s = scenario();
    if (unavailable) s.deps.listMessages = async () => { throw Error('offline'); };
    else s.messages[0].text = '要約だけです';
    const result = await fromOrder(s.state, order, cfg, s.deps, clock('08:00'));
    assert.equal(result.ok, false); assert.equal(result.status, 'blocked');
    assert(s.effects.some(e => e.type === 'write')); assert(s.effects.some(e => e.type === 'inbox'));
    assert(!s.effects.some(e => ['send', 'draft'].includes(e.type)));
  }
});
test('from-order の失敗 dry-run は振り替えと保存も実行しない', async () => {
  const s = scenario({ reply: '送らないで' }), before = structuredClone(s.state);
  const result = await fromOrder(s.state, order, cfg, s.deps, clock('10:00'), { dryRun: true });
  assert.equal(result.ok, false); assert.equal(result.status, 'blocked');
  assert.equal(s.effects.length, 0); assert.equal(s.snapshots.length, 0); assert.deepEqual(s.state, before);
});
test('from-order 正規送信は差し替えた送信を1回実行して読み戻す', async () => {
  const s = scenario();
  const result = await fromOrder(s.state, order, cfg, s.deps, clock('08:00'));
  assert.equal(result.ok, true); assert.equal(result.status, 'sent_verified');
  assert.equal(s.effects.filter(e => e.type === 'send').length, 1);
  const again = await fromOrder(s.state, order, cfg, s.deps, clock('08:01'));
  assert.equal(again.status, 'sent_verified'); assert.equal(s.effects.filter(e => e.type === 'send').length, 1);
  assert.match(renderStatus(s.state, clock('08:01')), /AI送信記録なし/);
});
test('AI送信記録なしは通してreason・statusに残す、読めるログは引き続き照合する', async t => {
  const dir = temp(t), s = scenario(), missing = path.join(dir, 'missing.jsonl');
  const entry = await registerApproval(s.state, s.input, { ...cfg, aiSendLogs: [missing] }, s.deps, clock('08:00'));
  assert.equal(entry.status, 'approved'); assert.match(entry.statusReason, /AI送信記録なし/);
  assert.match(renderStatus(s.state, clock('08:00')), /AI送信記録なし/);
  fs.mkdirSync(path.join(dir, '.claude')); fs.writeFileSync(path.join(dir, '.claude', 'log.jsonl'), '{bad}\nnull\n[]\n' + JSON.stringify({ messageID: 'approval' }));
  const logs = readAiSendLogs(['~/.claude/log.jsonl', missing], { home: dir });
  assert.equal(logs.missing, true); assert.equal(logs.rows.length, 1);
  s.deps.readAiSendLogs = () => logs;
  assert.equal((await verifyApproval(s.input, cfg, s.deps, clock('08:00'))).ok, false);
});
test('from-order CLI はJSONを1行出し不足時は台帳を作らない', async t => {
  const dir = temp(t), file = path.join(dir, 'prompt.txt'); fs.writeFileSync(file, '経路: mail');
  const run = spawnSync(process.execPath, ['tools/send-ledger.mjs', 'from-order', '--file', file], {
    encoding: 'utf8', windowsHide: true, env: { ...process.env, ORGIAST_HOME: dir, SEND_LEDGER_HOME: path.join(dir, 'ledger') } });
  assert.equal(run.status, 1); assert.equal(run.stdout.trim().split('\n').length, 1);
  assert.match(JSON.parse(run.stdout).reason, /必須行/); assert.equal(fs.existsSync(path.join(dir, 'ledger')), false);
  const bad = spawnSync(process.execPath, ['tools/send-ledger.mjs', 'from-order', '--unknown'], { encoding: 'utf8', windowsHide: true });
  assert.equal(bad.status, 1); assert.equal(JSON.parse(bad.stdout).ok, false);
  fs.writeFileSync(file, order);
  const s = scenario(), output = [], original = console.log; console.log = line => output.push(line);
  try {
    assert.equal(await main(['from-order', '--file', file, '--dry-run'], { ...s.deps, home: dir, env: {}, config: cfg, now: clock('08:00') }), 0);
  } finally { console.log = original; }
  assert.equal(output.length, 1); assert.equal(JSON.parse(output[0]).status, 'approved');
});

const q9 = () => JSON.parse(fs.readFileSync(new URL('./test-fixtures/send-ledger/q9-replay.json', import.meta.url), 'utf8'));
const k097 = () => JSON.parse(fs.readFileSync(new URL('./test-fixtures/send-ledger/k097-replay.json', import.meta.url), 'utf8'));
const temp = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-ledger-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };

test('unresolved address hands off silently at 30 minutes and first alerts at 60', async () => {
  const s = await approved(); s.entry.to = []; s.entry.addressPending = true;
  await escalate(s.state, s.entry.id, cfg, s.deps, clock('08:23'));
  const entry = s.state.items[s.entry.id];
  assert.equal(entry.status, 'approved'); assert.equal(entry.handoffCode, 'HANDOFF_ADDRESS');
  assert.equal(s.effects.filter(e => e.type === 'write').length, 1);
  assert(!s.effects.some(e => ['post', 'inbox', 'send', 'draft'].includes(e.type)));
  await escalate(s.state, entry.id, cfg, s.deps, clock('08:53'));
  assert.equal(s.effects.filter(e => e.type === 'post').length, 1);
  assert.equal(s.effects.find(e => e.type === 'post').sendLedgerGate.stages[entry.id], 'unsent60');
});

test('a new address-resolution attempt does not reuse an old Fuwa handoff', async () => {
  const s = await approved(); s.entry.addressEvidence = null;
  s.entry.escalations = [{ at: clock('08:00'), target: 'fuwa', cause: 'HANDOFF_ADDRESS' }, { at: clock('09:00'), target: 'grobo' }];
  s.entry.addressResolvedAt = clock('09:10');
  await escalate(s.state, s.entry.id, cfg, s.deps, clock('09:15'));
  assert.equal(s.state.items[s.entry.id].status, 'approved');
  assert.equal(s.state.items[s.entry.id].escalations.filter(e => e.target === 'fuwa').length, 2);
  assert.equal(s.effects.filter(e => e.type === 'write').length, 1);
});

test('chat ladder skips host and hands off to Grobo through Fuwa exactly once', async () => {
  for (const channel of ['line', 'messenger']) {
    const s = await approved(); s.entry.channel = channel;
    await escalate(s.state, s.entry.id, cfg, s.deps, clock('08:23'));
    assert.deepEqual(s.state.items[s.entry.id].escalations.map(e => e.target), ['fuwa']);
    assert(!s.effects.some(e => ['post', 'inbox', 'order'].includes(e.type)));
    await escalate(s.state, s.entry.id, cfg, s.deps, clock('09:23'));
    await escalate(s.state, s.entry.id, cfg, s.deps, clock('10:23'));
    const entry = s.state.items[s.entry.id];
    assert.deepEqual(entry.escalations.map(e => e.target), ['fuwa', 'grobo']);
    const handoffs = s.effects.filter(e => e.type === 'write' && e.file.endsWith('-grobo.md'));
    assert.equal(handoffs.length, 1);
    for (const text of [entry.bodyText, entry.approval.approvalMessageID, entry.toName, '送れなかった理由', '金さんに操作']) assert(handoffs[0].text.includes(text));
    assert.match(s.effects.find(e => e.type === 'post').text, /グロボへの引き渡しをふわに依頼しました（09:23）/);
    assert.doesNotMatch(s.effects.find(e => e.type === 'post').text, /判断が要る1点|解き方の指示/);
  }
});

test('reply hint and normalized unknown subject come from the actual presentation', async () => {
  const s = scenario(); s.messages[0].text = '既存のお客様スレッドへの返信です。\n' + s.messages[0].text;
  const entry = await registerApproval(s.state, { ...s.input, subject: '不明（本文内に件名記載なし）' }, cfg, s.deps, clock('08:00'));
  assert.equal(entry.subject, ''); assert.equal(entry.isThreadReply, true);
  assert.match(buildKimPost(entry, 'unsent60', clock('09:00')), /（既存スレッドへの返信）/);
});

test('replacement readback repairs a self-check source and closes only the matching unsent predecessor', async () => {
  const s = scenario();
  const original = '架空さん、見本さん\n\nこちらは旧日程についてご相談するための文面です。\n関係者と調整のうえで進め方をお知らせいただけますか。';
  s.messages[0].text = original;
  const old = await registerApproval(s.state, { ...s.input, channel: 'line', to: 'LINEグループ', toName: 'LINEグループ', bodyText: original }, cfg, s.deps, clock('08:00'));
  old.status = 'needs_full_text'; old.toName = '架空さん、見本さん'; old.approval.kind = 'summary_only'; old.approval.verifiedAt = null;
  const replacement = '架空さん、見本さん\n\nこちらは日程確定後の新たな条件についてご案内する文面です。\n関係者全員に新たな搬入日と搬出日をお知らせいたします。';
  s.messages.push(
    { id: 'replacement', chatID: 'fixture-chat', senderID: '@muse_assistant_fixture', at: clock('08:01'), text: replacement },
    { id: 'self-check', chatID: 'fixture-chat', senderID: '@muse_assistant_fixture', at: clock('08:02'), text: '自己点検の記録です。' },
    { id: 'replace-approval', chatID: 'fixture-chat', senderID: cfg.kimSenderIDs[0], at: clock('08:05'), text: '下の差し替え文面でLINEグループへ送って' });
  s.deps.extract = async batch => batch.map(() => ({ isExternalSend: true, recipientName: '架空さん、見本さん', channel: 'line', shownMessageID: 'self-check', kind: 'summary_only', bodyVerbatim: '' }));
  s.deps.searchMessages = async () => ({ items: [{ id: 'sent-replacement', chatID: 'target', text: replacement, isSender: true, at: clock('08:06') }] });
  const fullApproval = { ...old.approval, kind: 'full', verifiedAt: clock('08:00') };
  s.state.items.unrelated = structuredClone({ ...old, id: 'unrelated', status: 'approved', toName: '別グループ', presentedToName: '別の方様', approval: fullApproval });
  s.state.items.attempted = structuredClone({ ...old, id: 'attempted', status: 'approved', sendAttemptAt: clock('08:00'), approval: fullApproval });
  s.state.items.otherChat = structuredClone({ ...old, id: 'otherChat', status: 'approved', approval: { ...fullApproval, chatID: 'another-approval' } });
  await watchOnce(s.state, cfg, s.deps, clock('08:15'));
  const entry = itemsOf(s.state).find(e => e.approval.approvalMessageID === 'replace-approval');
  assert.equal(entry.status, 'sent_verified'); assert.equal(entry.approval.shownMessageID, 'replacement');
  assert.equal(entry.approval.kind, 'summary_only'); assert.equal(entry.approval.verifiedAt, null);
  assert.equal(s.state.items[old.id].status, 'superseded'); assert.equal(s.state.items[old.id].evidence, entry.id);
  for (const id of ['unrelated', 'attempted', 'otherChat']) assert.equal(s.state.items[id].status, 'approved');
  assert(!s.effects.some(e => ['post', 'inbox'].includes(e.type)));
});

test('Q9 replay: approved -> blocked -> fuwa + inbox + exact post -> unsent60 -> verified, never order-014', async () => {
  const output = [], result = await replay(q9(), cfg, line => output.push(line));
  const active = itemsOf(result.state).find(e => e.status === 'sent_verified');
  assert.equal(itemsOf(result.state).filter(e => e.status !== 'superseded').length, 1, 'one active send remains across clarification');
  assert.equal(itemsOf(result.state).find(e => e.status === 'superseded').evidence, active.id);
  assert(active); assert.equal(active.sent.messageId, 'sent-1602');
  assert(result.effects.some(e => e.type === 'write' && e.file === `push-outbox/send-ledger-${active.id}.md`));
  assert.equal(result.effects.filter(e => e.type === 'order').length, 0);
  const posts = result.effects.filter(e => e.type === 'post'); assert.equal(posts.length, 2);
  assert.equal(result.effects.filter(e => e.type === 'inbox' && e.stage === 'blocked').length, 1);
  assert.equal(posts[0].sendLedgerGate.stages[active.id], 'blocked'); assert.match(posts[1].text, /グロボへの引き渡しをふわに依頼しました/); assert.doesNotMatch(posts[1].text, /判断が要る1点|解き方の指示/);
  const intermediate = await replay({ ...q9(), timeline: q9().timeline.slice(0, 2) }, cfg, () => {});
  const blocked = itemsOf(intermediate.state).find(e => e.status === 'blocked');
  assert.equal(posts[0].text, buildKimPost(blocked, 'blocked', q9().timeline[1].at));
  assert(output.some(line => /approved/.test(line))); assert(output.some(line => /GATE_BLOCKED/.test(line))); assert(output.some(line => /unsent60/.test(line)));
  assert.match(renderStatus(result.state, clock('20:05')), /sent_verified（解消）/);
});
test('事故#97 replay: 社内送信指示を1件だけ登録し30分で実績なしを通知する', async () => {
  const result = await replay(k097(), cfg, () => {}), entries = itemsOf(result.state);
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.equal(entry.sendInstruction.recipientName, '伊藤');
  assert.equal(entry.sendInstruction.recipientClass, 'internal_1to1');
  assert.equal(entry.sendInstruction.mode, 'send_now');
  assert(entry.escalations.some(e => e.target === 'fuwa' && e.cause === 'send_instruction'));
  assert(result.effects.some(e => e.type === 'write' && e.file.includes(entry.id)));
  const post = result.effects.find(e => e.type === 'post' && e.sendLedgerGate.stages[entry.id] === 'send_instruction');
  assert(post); assert.match(post.text, /伊藤さんへの送信の指示（08:50）から/);
  assert(result.effects.some(e => e.type === 'inbox' && e.stage === 'send_instruction'));
  assert(Date.parse(post.at) < Date.parse('2026-12-19T10:26:00+09:00'));
});
test('事故#97 replay: 10:26の苦情を承認として引き継ぎ10:30には送信指示通知を増やさない', async () => {
  const fixture = structuredClone(k097());
  fixture.timeline.push({ at: '2026-12-19T10:30:00+09:00', action: 'watch' });
  const result = await replay(fixture, cfg, () => {}), entries = itemsOf(result.state);
  assert.equal(entries.length, 2);
  const instruction = entries.find(e => e.approval.approvalMessageID === 'instruction-0850');
  const complaint = entries.find(e => e.approval.approvalMessageID === 'complaint-1026');
  assert.equal(instruction.status, 'superseded');
  assert.equal(complaint.status, 'approved');
  assert.equal(complaint.sendInstruction, undefined);
  const notices = result.effects.filter(e => e.sendLedgerGate?.stages?.[instruction.id] === 'send_instruction');
  assert.deepEqual(notices.filter(e => e.type === 'post').map(e => e.at), [
    '2026-12-19T09:25:00+09:00',
    '2026-12-19T10:25:00+09:00',
  ]);
  assert(!notices.some(e => e.at === '2026-12-19T10:30:00+09:00' && ['post', 'inbox'].includes(e.type)));
  assert.equal(entries.filter(e => e.status !== 'superseded').length, 1);
});
test('事故#97 replay: 社内名簿の捨てる処理より明示的な送信指示を優先する', async () => {
  const fixture = structuredClone(k097());
  fixture.config.internalRecipients = { lineDisplayNames: ['伊藤 和晃', '伊藤'] };
  const result = await replay(fixture, cfg, () => {}), entries = itemsOf(result.state);
  assert.equal(entries.length, 1);
  assert(entries[0].sendInstruction);
  assert(result.effects.some(e => e.type === 'post' && e.at === '2026-12-19T09:25:00+09:00'
    && e.sendLedgerGate?.stages?.[entries[0].id] === 'send_instruction'));

  const s = scenario(), internalCfg = { ...cfg, internalRecipients: fixture.config.internalRecipients };
  const discarded = await registerApproval(s.state, { ...s.input, toName: '伊藤' }, internalCfg, s.deps, clock('08:00'));
  assert.equal(discarded, null);
  assert.equal(itemsOf(s.state).length, 0);
});
test('事故#97 replay反例: 文面の提示依頼だけでは送信指示を登録しない', async () => {
  const fixture = structuredClone(k097());
  fixture.messages[0].text = '伊藤さんに送る文面を作って見せて';
  const result = await replay(fixture, cfg, () => {});
  assert.equal(itemsOf(result.state).filter(e => e.sendInstruction).length, 0);
  assert.equal(result.effects.filter(e => ['post', 'inbox'].includes(e.type)
    && Object.values(e.sendLedgerGate?.stages ?? {}).includes('send_instruction')).length, 0);
});
test('事故#97 replay反例: 社外宛て指示は全文確認待ちで即送信扱いにしない', async () => {
  const fixture = structuredClone(k097());
  fixture.messages[0].text = '山田商事の佐藤様にメールで見積の件を伝えて';
  const result = await replay(fixture, cfg, () => {});
  const instructions = itemsOf(result.state).filter(e => e.sendInstruction);
  assert.equal(instructions.length, 1);
  assert.equal(instructions[0].sendInstruction.recipientClass, 'external');
  assert.equal(instructions[0].sendInstruction.mode, 'present_first');
  const post = result.effects.find(e => e.type === 'post'
    && e.sendLedgerGate?.stages?.[instructions[0].id] === 'send_instruction');
  assert(post); assert.match(post.text, /全文の確認（送信カード）待ちです。/);
  assert.doesNotMatch(post.text, /ふわが送ります/);
});
test('事故#97 replay反例: グループ宛て指示は即送信の区分にしない', async () => {
  const fixture = structuredClone(k097());
  fixture.messages[0].text = '制作グループに明日の集合時間を伝えて';
  const result = await replay(fixture, cfg, () => {});
  assert.equal(itemsOf(result.state).filter(e => e.sendInstruction).length, 0);
});
test('Tango-style readback precedes alerts, and counterfactual posts once in active quiet-hour chat', async () => {
  for (const alreadySent of [true, false]) {
    const s = scenario({ time: '22:12', shownAt: '22:10', reply: 'それでおくって' });
    // Isolate notice/readback behavior from actual execution in this test.
    s.deps.executeEntry = async () => {};
    // Actual subsequent Kim activity is required by the quiet-hour exception.
    s.messages.push({ id: 'recent', chatID: 'fixture-chat', at: clock('22:50'), senderID: cfg.kimSenderIDs[0], text: '別件の報告を読みました' });
    if (alreadySent) s.mail.push({ id: 'sent-2235', at: clock('22:35'), to: s.input.to, cc: [], subject: s.input.subject, body: s.input.bodyText, labels: ['SENT'] });
    await watchOnce(s.state, cfg, s.deps, clock('23:15'));
    const entry = itemsOf(s.state)[0];
    assert.equal(entry.status, alreadySent ? 'sent_verified' : 'approved');
    const posts = s.effects.filter(e => e.type === 'post'); assert.equal(posts.length, alreadySent ? 0 : 1);
    if (!alreadySent) assert.equal(posts[0].sendLedgerGate.stages[entry.id], 'unsent60');
  }
});
test('C-13 undelegated sender blocks, transfers and requests only a decision', async () => {
  const s = await approved(); s.entry.from = 'undelegated@example.test';
  await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
  assert.equal(s.state.items[s.entry.id].blockCode, 'SENDER_NOT_DELEGATED');
  assert(s.effects.some(e => e.type === 'write')); assert.match(s.effects.find(e => e.type === 'post').text, /判断が要る1点/);
  assert(!s.effects.some(e => e.type === 'send'));
});
test('#68 instruction without a full show queues fuwa immediately and one inbox only after 60 minutes', async () => {
  const s = scenario(); s.messages.shift();
  await watchOnce(s.state, cfg, s.deps, clock('08:00'));
  const entry = itemsOf(s.state)[0]; assert.equal(entry.status, 'needs_full_text');
  assert.match(s.effects.find(e => e.type === 'write').text, /全文を【送信文面】/);
  assert.equal(s.effects.filter(e => e.type === 'post').length, 0);
  await watchOnce(s.state, cfg, s.deps, clock('08:53'));
  assert.equal(s.effects.filter(e => e.type === 'post').length, 0);
  assert.equal(s.effects.filter(e => e.type === 'inbox' && e.stage === 'needs_full_text').length, 0);
  await watchOnce(s.state, cfg, s.deps, clock('09:00'));
  assert.equal(s.effects.filter(e => e.type === 'inbox' && e.stage === 'needs_full_text').length, 1);
});

test('needs_full_text rereads excerpts and merges later approval immediately before a due inbox', async () => {
  const s = scenario(); s.messages.shift();
  await watchOnce(s.state, cfg, s.deps, clock('08:00'));
  const partial = itemsOf(s.state)[0]; partial.toName = '川村';
  const sentText = 'こちらの予定について関係者へ共有するための十分に長い匿名化された文面です。\n当日の進行と集合時刻についてこの内容で確定したことをお知らせします。';
  partial.excerpts = sentText.split('\n'); partial.channel = 'line'; partial.targetChatID = 'target';
  s.messages.push({ id: 'sent-later', chatID: 'target', isSender: true, at: clock('08:59'), text: sentText });
  await watchOnce(s.state, cfg, s.deps, clock('09:00'));
  assert.equal(s.state.items[partial.id].status, 'sent_verified');
  assert.equal(s.effects.filter(e => e.type === 'inbox' && e.stage === 'needs_full_text').length, 0);
});

test('auto intake discards internal addressees and removes their pending candidate', async () => {
  const s = scenario();
  s.messages[0].text = s.messages[0].text.replace('customer@example.test / 経路: mail', '佐藤さん / 経路: line');
  await autoIntake(s.state, cfg, s.deps, clock('08:00'));
  assert.equal(itemsOf(s.state).length, 0); assert.equal(s.state.pendingCandidates.length, 0);
  assert(s.effects.length === 0); assert(s.snapshots.length === 0);
  const existing = await approved(); existing.entry.toName = '佐藤さん'; existing.entry.to = [];
  existing.deps.discoverChats = async () => [];
  await watchOnce(existing.state, cfg, existing.deps, clock('08:00'));
  assert.equal(itemsOf(existing.state).length, 0);
});
test('non-approval identity, question and reaction are never auto-registered', async () => {
  for (const reply of ['AはBさん', 'それで送っていいですか？', '👍', 'はい']) {
    const s = scenario({ reply });
    if (reply === 'はい') s.messages.splice(1, 0, { id: 'middle', chatID: 'fixture-chat', at: clock('07:40'), senderID: '@other', text: '別件' });
    await autoIntake(s.state, cfg, s.deps, clock('08:00'));
    assert.equal(itemsOf(s.state).length, 0, reply);
  }
});
test('送信直前の再読込で変更・取消・読取失敗を止め、他人の指示や無関係な発言は通す', async () => {
  for (const [text, code, senderID = cfg.kimSenderIDs[0]] of [
    ['過去の担当者に送って', 'CHANGED_AFTER_APPROVAL'], ['待って', 'CHANGED_AFTER_APPROVAL'],
    ['読取失敗', 'APPROVAL_UNVERIFIED'], ['空応答', 'APPROVAL_UNVERIFIED'],
    ['了解です'], ['送らないで', undefined, '@another'],
  ]) {
    const s = await approved(scenario({ reply: 'この文案でcustomer@example.testへ送信する' }));
    s.deps.judge = async () => {
      if (text === '読取失敗') s.deps.listMessages = async () => { throw Error('offline'); };
      else if (text === '空応答') s.deps.listMessages = async () => ({ items: [] });
      else s.messages.push({ ...s.messages[1], id: 'late', text, senderID, at: clock('08:01') });
      return { decision: 'pass' };
    };
    s.deps.clock = () => clock('08:02');
    const result = await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
    assert.equal(s.effects.some(e => e.type === 'send'), !code, text);
    if (code) {
      assert.equal(result.blockCode, code);
      assert.ok(!s.snapshots.some(snapshot => snapshot.items[s.entry.id].status === 'executing'));
      assert.ok(s.effects.some(e => e.type === 'write'));
    } else assert.equal(result.status, 'sent_verified');
  }
});
test('宛先の変更・会社内の重複を止めた振り替え先に旧承認での送信を指示しない', async () => {
  for (const code of ['CHANGED_AFTER_APPROVAL', 'DUP_SAME_ORG']) {
    const s = await approved();
    if (code === 'CHANGED_AFTER_APPROVAL') s.messages.push({ ...s.messages[1], id: 'change', at: clock('07:59'), text: '木下さんに送って' });
    else s.deps.sendDraft = async () => { throw Object.assign(Error('重複'), { code: 'SEND_CONSISTENCY_BLOCKED', findings: [{ code }] }); };
    const result = await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
    assert.equal(result.blockCode, code);
    const text = s.effects.find(e => e.type === 'write').text;
    assert.match(text, /送信しない|再送しない/);
    assert.doesNotMatch(text, /で送る。/);
  }
});
test('別プロセスのheldとsupersededを上書きせず、通知と振り替えを行う', async () => {
  for (const status of ['held', 'superseded']) {
    const s = await approved();
    let read = false;
    s.deps.reloadEntry = id => {
      assert.equal(id, s.entry.id);
      read = true;
      return { ...s.entry, status, statusReason: '宛先を再確認' };
    };
    const result = await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
    assert.equal(read, true);
    assert.equal(result.status, status);
    assert.equal(result.blockCode, 'HELD_FOR_CHANGE');
    assert.match(s.effects.find(e => e.type === 'write').text, /送信しない/);
    assert.ok(s.effects.some(e => e.type === 'inbox'));
    assert.ok(!s.effects.some(e => e.type === 'send'));
    assert.ok(s.snapshots.slice(1).every(snapshot => snapshot.items[s.entry.id].status === status));
  }
});
test('holdは未送信の同一ドメインに限定し、release後は承認を再照合する', async t => {
  const dir = temp(t), s = await approved(), id = s.entry.id;
  for (const [key, to, status] of [['other', 'a@other.test', 'approved'], ['done', 'b@example.test', 'sent_verified'],
    ['same', 'b@example.test', 'blocked'], ['suffix', 'b@badexample.test', 'approved']]) {
    s.state.items[key] = { ...s.entry, id: key, status, to: [to] };
  }
  const save = async state => writeAtomic(path.join(dir, 'state.json'), JSON.stringify(state));
  await save(s.state);
  const deps = { ...s.deps, save, env: { SEND_LEDGER_HOME: dir }, config: cfg, now: clock('08:00') };
  const gate = () => judgeMail({}, { env: deps.env, home: dir, targets: [{ ledgerEntryId: id }] });
  assert.equal(gate().decision, 'pass');
  await main(['hold', '--domain', 'EXAMPLE.test', '--reason', '宛先差替', '--by', 'ふわ'], deps);
  const held = loadLedger(dir);
  assert.deepEqual(itemsOf(held).filter(e => e.status === 'held').map(e => e.id), [id, 'same']);
  assert.match(renderStatus(held, clock('08:00')), /held.*宛先差替.*ふわ/);
  assert.equal(gate().decision, 'block');
  assert.equal(await main(['execute', id], deps), 1);
  await main(['release', id, '--by', 'ふわ'], deps);
  assert.equal(gate().decision, 'pass');
  await main(['hold', id, '--reason', '確認中', '--by', 'ふわ'], deps);
  await assert.rejects(main(['release', id], deps), /by/);
  await main(['release', id, '--by', 'ふわ'], deps);
  s.messages.push({ ...s.messages[1], at: clock('07:59'), id: 'late', text: '木下さんに送って' });
  assert.equal(await main(['execute', id], deps), 1);
  assert.equal(loadLedger(dir).items[id].blockCode, 'CHANGED_AFTER_APPROVAL');
  assert.ok(!s.effects.some(e => e.type === 'send'));
});
test('watch受信箱のholdとreleaseを一度ずつ反映し、解除後は正規の送信が通る', async () => {
  const s = await approved(), id = s.entry.id;
  const requests = [{ id: 'hold.json', input: { command: 'hold', domain: 'example.test', reason: '確認', by: 'ふわ' } }];
  s.deps.readInbox = async () => requests;
  await watchOnce(s.state, cfg, s.deps, clock('08:00'));
  assert.equal(s.state.items[id].status, 'held');
  requests.push({ id: 'release.json', input: { command: 'release', id, by: 'ふわ' } });
  await watchOnce(s.state, cfg, s.deps, clock('08:01'));
  assert.equal(s.state.items[id].status, 'approved');
  assert.deepEqual(s.state.inboxProcessed, ['hold.json', 'release.json']);
  assert.equal((await executeEntry(s.state, id, cfg, s.deps, clock('08:02'))).status, 'sent_verified');
});
test('実アダプターはローカル台帳を再読込し、保留・解除を承認の新規登録と区別する', async t => {
  const { liveDependencies } = await import('./lib/send-ledger-adapters.mjs');
  const home = temp(t), dir = path.join(home, 'ledger');
  const deps = await liveDependencies({ home, dir, cfg }, { reports: home });
  const write = status => writeAtomic(path.join(dir, 'state.json'), JSON.stringify({ items: { test: { status } } }));
  write('approved');
  assert.equal(deps.reloadEntry('test').status, 'approved');
  write('held');
  assert.equal(deps.reloadEntry('test').status, 'held');
  await deps.request({ command: 'hold', id: 'test', reason: '確認', by: 'ふわ' });
  await deps.request({ command: 'release', id: 'test', by: 'ふわ' });
  assert.deepEqual((await deps.readInbox()).map(r => r.input.command).sort(), ['hold', 'release']);
  await assert.rejects(deps.request({ command: 'approve' }), /approval/);
});
test('実行ロック中のholdは受信箱を経由して送信予約前に反映する', async t => {
  const dir = temp(t), s = await approved(), id = s.entry.id, inbox = [];
  const deps = { ...s.deps, config: cfg, env: { SEND_LEDGER_HOME: dir }, now: clock('08:00'),
    request: async input => inbox.push({ id: 'hold.json', input }), readInbox: async () => inbox,
    save: async state => writeAtomic(path.join(dir, 'state.json'), JSON.stringify(state)) };
  await deps.save(s.state);
  deps.judge = async () => {
    await main(['hold', id, '--reason', '訂正', '--by', 'ふわ'], deps);
    return { decision: 'pass' };
  };
  assert.equal(await main(['execute', id], deps), 1);
  assert.equal(loadLedger(dir).items[id].status, 'held');
  assert.ok(!s.effects.some(e => e.type === 'send'));
});
test('予約後のGmail照合中に届いた保留と変更指示もPOST前に止め、変更なしなら送る', async () => {
  for (const code of ['HELD_FOR_CHANGE', 'CHANGED_AFTER_APPROVAL', null]) {
    const s = await approved(), send = s.deps.sendDraft;
    s.deps.sendDraft = async (entry, draft, beforeDispatch) => {
      assert.ok(entry.sendAttemptAt);
      if (code === 'HELD_FOR_CHANGE') s.deps.readInbox = async () => [
        { id: 'late.json', input: { command: 'hold', id: entry.id, by: 'ふわ', reason: '変更中' } }];
      if (code === 'CHANGED_AFTER_APPROVAL') s.messages.push({ ...s.messages[1], id: 'late', at: clock('08:00'), text: '木下さんに送って' });
      await beforeDispatch();
      return send(entry, draft);
    };
    const result = await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
    assert.equal(s.effects.some(e => e.type === 'send'), !code);
    if (code) {
      assert.equal(result.blockCode, code);
      assert.equal(result.sendAttemptAt, undefined);
    } else assert.equal(result.status, 'sent_verified');
  }
});
test('successful execution reserves before sending, reads back, and cannot send twice', async () => {
  const s = await approved();
  const sent = await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
  assert.equal(sent.status, 'sent_verified'); assert.equal(sent.sent.messageId, 'sent');
  assert(s.snapshots.some(state => state.items[s.entry.id].status === 'executing' && state.items[s.entry.id].sendAttemptAt));
  await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('09:00'));
  assert.equal(s.effects.filter(e => e.type === 'send').length, 1);
});
test('readback detects preexisting sent mail and execution creates no draft', async () => {
  const s = await approved(); s.mail.push({ id: 'existing', at: clock('07:58'), to: s.entry.to, cc: [], subject: s.entry.subject, body: s.entry.bodyText, labels: ['SENT'] });
  assert.equal((await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'))).status, 'sent_verified');
  assert(!s.effects.some(e => ['send', 'draft'].includes(e.type)));
});
test('one-character draft change, recipient/Bcc or attachment change blocks before send', async () => {
  for (const change of [{ body: '違う本文' }, { to: 'other@example.test' }, { bcc: 'hidden@example.test' }, { hasAttachments: true }, { from: 'other@example.test' }]) {
    const s = await approved(); const original = s.deps.loadDraft;
    s.deps.loadDraft = async e => ({ ...await original(e), ...change });
    await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
    assert.equal(s.state.items[s.entry.id].blockCode, 'BODY_MISMATCH'); assert(!s.effects.some(e => e.type === 'send'));
  }
});
test('approval is fetched again; deleted or edited approval blocks immediately', async () => {
  const s = await approved(); s.messages[1].text = '送らないで';
  await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
  assert.equal(s.state.items[s.entry.id].blockCode, 'APPROVAL_UNVERIFIED'); assert(s.effects.some(e => e.type === 'write'));
});
test('all execution failures escalate within same invocation, unsupported channel included', async () => {
  for (const failAt of ['checkRoute', 'createDraft', 'loadDraft', 'judge', 'sendDraft', 'unsupported']) {
    const s = await approved();
    if (failAt === 'unsupported') s.entry.channel = 'line';
    else s.deps[failAt] = async () => { throw Error(`${failAt} failed`); };
    await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
    assert.equal(s.state.items[s.entry.id].status, 'blocked', failAt);
    assert(s.effects.some(e => e.type === 'write'), failAt); assert(s.effects.some(e => e.type === 'inbox'), failAt); assert(s.effects.some(e => e.type === 'post'), failAt);
  }
});
test('uncertain acceptance and readback permission errors never cause blind retries', async () => {
  const s = await approved(); let sends = 0;
  s.deps.sendDraft = async () => { sends++; throw Error('timeout after acceptance'); };
  await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
  await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:01'));
  assert.equal(sends, 1); assert.equal(s.state.items[s.entry.id].blockCode, 'READBACK_MISSING');
  const denied = await approved(); denied.deps.searchGmail = async () => { throw Error('403 permission'); };
  await executeEntry(denied.state, denied.entry.id, cfg, denied.deps, clock('08:00'));
  assert(!denied.effects.some(e => e.type === 'send')); assert.match(denied.state.items[denied.entry.id].lastReadbackError.message, /403/);
});
test('quiet blocked defers until 07:00 with immediate inbox; recent Kim bypasses quiet hours', async () => {
  for (const active of [false, true]) {
    const s = await approved(scenario({ time: '22:12', shownAt: '22:10' }), clock('22:15'));
    if (active) s.entry.lastKimAt = clock('23:00');
    await blockEntry(s.state, s.entry.id, '停止', 'GATE_BLOCKED', cfg, s.deps, clock('23:30'));
    assert.equal(s.effects.filter(e => e.type === 'inbox').length, 1);
    assert.equal(s.effects.filter(e => e.type === 'post').length, active ? 1 : 0);
    if (!active) {
      await watchOnce(s.state, cfg, s.deps, '2026-12-16T07:00:00+09:00');
      assert.equal(s.effects.filter(e => e.type === 'post').length, 1);
      assert.equal(s.effects.find(e => e.type === 'post').sendLedgerGate.stages[s.entry.id], 'blocked');
    }
  }
});
test('failed extraction and daily budget keep pending candidates across the cursor', async () => {
  const s = scenario(); s.messages[0].text = '先方へのメール案です。\n' + s.input.bodyText;
  const limited = { ...cfg, dailyLlmBudget: 1 };
  await watchOnce(s.state, limited, s.deps, clock('08:00'));
  assert.equal(s.state.pendingCandidates.length, 1); assert.equal(s.state.llmUsageByDay['20261215'], 1);
  let calls = 0; s.deps.extract = async () => { calls++; return []; };
  await watchOnce(s.state, limited, s.deps, clock('09:00')); assert.equal(calls, 0); assert.equal(s.state.pendingCandidates.length, 1);
  s.deps.extract = async batch => { calls++; assert.equal(batch.length, 1); return [{ isExternalSend: true, channel: 'mail', toAddress: 'customer@example.test', recipientName: '架空商事', subject: s.input.subject, bodyVerbatim: s.input.bodyText + '捏造', kind: 'full' }]; };
  await watchOnce(s.state, cfg, s.deps, '2026-12-16T08:00:00+09:00');
  assert.equal(calls, 1); assert.equal(itemsOf(s.state)[0].status, 'needs_full_text');
});
test('LLM batches at most eight, uses fallback, rejects nonexternal and retries malformed output', async () => {
  const s = scenario(); s.messages[0].text = 'メール本文案\n' + s.input.bodyText;
  for (let i = 1; i < 10; i++) s.messages.push({ ...s.messages[1], id: `approval-${i}`, at: `2026-12-15T07:53:${String(i).padStart(2, '0')}+09:00` });
  const calls = [];
  s.deps.extract = async (batch, provider) => { calls.push([batch.length, provider]); if (provider === 'deepseek') throw Error('unavailable'); return batch.map(() => ({ isExternalSend: false })); };
  await autoIntake(s.state, cfg, s.deps, clock('08:00'));
  assert.deepEqual(calls, [[8, 'deepseek'], [8, 'mistral'], [2, 'deepseek'], [2, 'mistral']]);
  assert.equal(itemsOf(s.state).length, 0); assert.equal(s.state.pendingCandidates.length, 0);
});
test('inbox ignores forged status/verification and duplicate approval IDs', async () => {
  const s = scenario(); s.messages[1].senderID = '@impostor';
  const forged = { ...s.input, status: 'approved', approval: { ...s.input.approval, verifiedAt: clock('08:00') } };
  s.deps.readInbox = async () => [{ id: 'request.json', input: forged }];
  await watchOnce(s.state, cfg, s.deps, clock('08:00'));
  await watchOnce(s.state, cfg, s.deps, clock('08:01'));
  assert.equal(itemsOf(s.state).length, 1); assert.equal(itemsOf(s.state)[0].status, 'needs_full_text'); assert.equal(itemsOf(s.state)[0].approval.verifiedAt, null);
});
test('resolve requires actual message evidence; sent completion requires matching readback', async () => {
  const s = await approved();
  await assert.rejects(resolveEntry(s.state, s.entry.id, 'sent_verified', 'invented', 'tester', cfg, s.deps, clock('08:00')));
  await assert.rejects(resolveEntry(s.state, s.entry.id, 'superseded', '', 'tester', cfg, s.deps, clock('08:00')));
  s.messages.push({ id: 'cancel', at: clock('08:00'), chatID: 'fixture-chat', senderID: '@impostor', text: '送らないで' });
  await assert.rejects(resolveEntry(s.state, s.entry.id, 'withdrawn', 'cancel', 'tester', cfg, s.deps, clock('08:00')));
  s.messages.at(-1).senderID = cfg.kimSenderIDs[0];
  assert.equal((await resolveEntry(s.state, s.entry.id, 'withdrawn', 'cancel', 'tester', cfg, s.deps, clock('08:00'))).status, 'withdrawn');
});
test('persistent lock excludes concurrent execution; corruption is never replaced with an empty ledger', async t => {
  const dir = temp(t);
  await withLedgerLock(dir, async () => { await assert.rejects(withLedgerLock(dir, async () => {}), /更新中/); });
  assert(!fs.existsSync(path.join(dir, 'state.lock')));
  writeAtomic(path.join(dir, 'state.json'), JSON.stringify(emptyLedger())); assert.equal(loadLedger(dir).version, 1);
  writeAtomic(path.join(dir, 'state.json'), '{'); assert.throws(() => loadLedger(dir));
});
test('CLI help and replay run in isolated home without loading live adapters or writing state', t => {
  const dir = temp(t);
  for (const argv of [['--help'], ['watch', '--replay', 'tools/test-fixtures/send-ledger/q9-replay.json', '--dry-run']]) {
    const result = spawnSync(process.execPath, ['tools/send-ledger.mjs', ...argv], { encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: dir, SEND_LEDGER_HOME: path.join(dir, 'ledger') }, windowsHide: true });
    assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, argv[0] === '--help' ? /approve --chat/ : /sent_verified/);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});
test('CLI has no verification bypass and does not create a lock on invalid arguments', async t => {
  const dir = temp(t);
  await assert.rejects(main(['approve', '--skip-verification'], { home: dir, config: cfg }), /不明な引数/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('legacy hook reservation is durable and can be consumed only once', async t => {
  const dir = temp(t), s = await approved();
  const save = async state => writeAtomic(path.join(dir, 'state.json'), JSON.stringify(state));
  await save(s.state);
  await assert.rejects(reserveApprovals([s.entry.id, s.entry.id], { dir, deps: { save } }), /複数/);
  await reserveApprovals([s.entry.id], { dir, deps: { save }, now: clock('08:00') });
  const stored = loadLedger(dir).items[s.entry.id]; assert.equal(stored.status, 'executing'); assert(stored.sendAttemptAt);
  await assert.rejects(reserveApprovals([s.entry.id], { dir, deps: { save }, now: clock('08:01') }), /使用済み/);
});
test('budget checkpoints retain not-yet-extracted candidates across a crash', async () => {
  const s = scenario(); s.messages[0].text = '先方へのメール案\n' + s.input.bodyText;
  await autoIntake(s.state, cfg, s.deps, clock('08:00'));
  assert(s.snapshots.length); assert(s.snapshots[0].cursors['fixture-chat']); assert.equal(s.snapshots[0].pendingCandidates.length, 1);
});
test('dry-run wrappers suppress injected writes, posts, orders and saves too', async t => {
  const home = temp(t), s = await approved();
  const dir = path.join(home, '.claude', 'send-ledger'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'state.json'); const content = JSON.stringify(s.state); fs.writeFileSync(file, content);
  const fail = async () => { throw Error('write escaped dry-run'); };
  await main(['block', s.entry.id, '--reason', 'offline test', '--dry-run'], { ...s.deps, home, env: {}, config: cfg, now: clock('08:00'), save: fail, write: fail, post: fail, appendOrder: fail, addInbox: fail });
  assert.equal(fs.readFileSync(file, 'utf8'), content); assert(!fs.existsSync(path.join(dir, 'state.lock')));
});
test('live adapter module has valid imports without performing any live action', async () => {
  const module = await import('./lib/send-ledger-adapters.mjs'); assert.equal(typeof module.liveDependencies, 'function');
  const message = module.discoverChatsFailureMessage({ status: '失敗', reason: '匿名化した一時障害 token=fake-secret-value access_token=another-secret', fixedCount: 2, discoveredCount: 0 });
  assert.match(message, /Beeperチャット探索に失敗しました: 匿名化した一時障害/);
  assert.match(message, /固定2件・発見0件/); assert.doesNotMatch(message, /fake-secret-value|another-secret/);
});
test('a successful scan clears stale errors from the failed scope', async () => {
  const s = scenario();
  const discover = s.deps.discoverChats;
  s.deps.discoverChats = async () => { throw Error('匿名化した探索障害'); };
  await watchOnce(s.state, cfg, s.deps, clock('08:00'));
  assert.deepEqual(s.state.errors.map(error => error.scope), ['scan']);
  s.deps.discoverChats = discover;
  await watchOnce(s.state, cfg, s.deps, clock('08:01'));
  assert.equal(s.state.errors.some(error => error.scope === 'scan'), false);
});
test('successful scoped chat scan and mirror remove only their matching stale errors', async () => {
  const s = scenario();
  const chatScope = `scan:${s.input.approval.chatID}`;
  s.state.errors.push({ at: clock('07:00'), scope: chatScope, message: 'old chat error' });
  await autoIntake(s.state, cfg, s.deps, clock('08:00'));
  assert.equal(s.state.errors.some(error => error.scope === chatScope), false);
  const approvedState = await approved();
  approvedState.state.errors.push({ at: clock('07:00'), scope: 'mirror', message: 'old mirror error' });
  await blockEntry(approvedState.state, approvedState.entry.id, '匿名化した停止理由', 'GATE_BLOCKED', cfg, approvedState.deps, clock('08:01'));
  assert.equal(approvedState.state.errors.some(error => error.scope === 'mirror'), false);
});
test('readback uses post-send time and bounded retries for eventual sent-folder visibility', async () => {
  const s = await approved(); let searches = 0, waits = 0;
  s.deps.clock = () => clock('08:01');
  s.deps.searchGmail = async ({ user }) => ({ user, messages: ++searches > 4 ? s.mail : [] });
  s.deps.waitReadback = async () => { waits++; };
  s.deps.sendDraft = async e => {
    s.mail.push({ id: 'later', at: '2026-12-15T08:00:30+09:00', to: e.to, cc: e.cc, subject: e.subject, body: e.bodyText, labels: ['SENT'] });
    return { sentMessageId: 'later' };
  };
  const result = await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
  assert.equal(result.status, 'sent_verified'); assert.equal(waits, 1); assert.equal(result.sent.messageId, 'later');
});
test('inbox outage never prevents pending entries being read back', async () => {
  const s = await approved();
  s.deps.readInbox = async () => { throw Error('Drive offline'); };
  s.mail.push({ id: 'delivered', at: clock('08:00'), to: s.entry.to, cc: s.entry.cc, subject: s.entry.subject, body: s.entry.bodyText, labels: ['SENT'] });
  await watchOnce(s.state, cfg, s.deps, clock('09:00'));
  assert.equal(s.state.items[s.entry.id].status, 'sent_verified'); assert(s.state.errors.some(e => /Drive offline/.test(e.message)));
  assert.equal(s.effects.filter(e => e.type === 'post').length, 0);
});
test('a dead process lock is recovered, while a live process lock is retained', async t => {
  const dir = temp(t), child = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  fs.writeFileSync(path.join(dir, 'state.lock'), JSON.stringify({ pid: child.pid, at: clock('08:00') }));
  await withLedgerLock(dir, async () => { assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'state.lock'), 'utf8')).pid, process.pid); });
  assert(fs.readdirSync(dir).some(name => name.startsWith('state.lock.abandoned.')));
});

test('LLM selects an older presentation among five candidates; exact source is reverified', async () => {
  const s = scenario();
  s.messages[0].text = '---\n' + s.input.bodyText.repeat(5) + '\n---';
  s.input.bodyText = s.input.bodyText.repeat(5);
  s.messages.push({ id: 'explanation', chatID: 'fixture-chat', senderID: '@muse_assistant_fixture', at: clock('07:50'), text: '先ほどの提示済みの文面で送ります。' });
  s.deps.extract = async batch => {
    assert(batch[0].candidates.length <= 5); assert(batch[0].candidates.some(c => c.shownMessageID === 'shown'));
    return [{ isExternalSend: true, channel: 'mail', recipientName: '架空商事', toAddress: '', kind: 'full', shownMessageID: 'shown', bodyVerbatim: s.input.bodyText }];
  };
  await autoIntake(s.state, cfg, s.deps, clock('08:00'));
  const entry = itemsOf(s.state)[0];
  assert.equal(entry.status, 'approved'); assert.equal(entry.addressPending, true); assert.equal(entry.approval.shownMessageID, 'shown');
});

test('set-address requires every To and Cc address to have a recent real exchange; request is supported', async () => {
  const s = await approved();
  s.entry.to = []; s.entry.addressPending = true;
  s.mail.push({ id: 'known-history', from: 'known@example.test', to: cfg.mailboxes[0], at: clock('07:00'), labels: ['INBOX'] });
  await assert.rejects(setAddress(s.state, s.entry.id, { to: 'known@example.test', cc: 'unknown@example.test', by: 'tester' }, cfg, s.deps, clock('08:00')), /365/);
  assert.equal(s.state.items[s.entry.id].addressPending, true);
  const verified = structuredClone(s.entry.approval);
  s.deps.readInbox = async () => [{ id: 'address-request', input: { command: 'set-address', id: s.entry.id, to: 'known@example.test', by: 'tester', threadId: 'known-thread', status: 'sent_verified' } }];
  await watchOnce(s.state, cfg, s.deps, clock('08:00'));
  const entry = s.state.items[s.entry.id]; assert.equal(entry.status, 'approved'); assert.deepEqual(entry.approval, verified);
  assert.equal(entry.addressEvidence.messages[0].messageId, 'known-history'); assert.equal(entry.threadId, 'known-thread');
});

test('unresolved address blocks execution without weakening full approval', async () => {
  const s = await approved(); s.entry.to = []; s.entry.addressPending = true;
  s.messages[0].text = s.messages[0].text.replace('customer@example.test', '架空商事'); s.entry.toName = '架空商事';
  await executeEntry(s.state, s.entry.id, cfg, s.deps, clock('08:00'));
  assert.equal(s.state.items[s.entry.id].blockCode, 'ADDRESS_UNRESOLVED');
  assert(!s.effects.some(e => e.type === 'send')); assert.doesNotMatch(s.effects.find(e => e.type === 'post').text, /全文の承認がまだ/);
});

test('same recipient instruction is superseded by approved presentation, never independently notified', async () => {
  const s = scenario();
  const first = await registerApproval(s.state, { ...s.input, toName: '架空商事 様', bodyText: '', approval: { ...s.input.approval, shownMessageID: 'missing' } }, cfg, s.deps, clock('08:00'));
  s.messages.push({ ...s.messages[1], id: 'later-approval', at: clock('08:01') });
  const second = await registerApproval(s.state, { ...s.input, toName: '架空商事', approval: { ...s.input.approval, approvalMessageID: 'later-approval' } }, cfg, s.deps, clock('08:02'));
  assert.equal(s.state.items[first.id].status, 'superseded'); assert.equal(s.state.items[first.id].evidence, second.id);
  await escalate(s.state, first.id, cfg, s.deps, clock('10:00'));
  assert.equal(s.effects.filter(e => e.type === 'post').length, 0);
});

test('watch executes on host directly after 30 minutes, never through order-014', async () => {
  const s = await approved(); let called = 0;
  s.deps.executeEntry = async (...args) => { called++; return executeEntry(...args, { dryRun: true }); };
  await watchOnce(s.state, cfg, s.deps, clock('08:30'));
  assert.equal(called, 1); assert(!s.effects.some(e => e.type === 'order'));
  assert(s.state.items[s.entry.id].escalations.some(e => e.target === cfg.hostPC && e.direct));
});

test('recent Fuwa sending prevents takeover; after push timeout the host can execute', async () => {
  const s = await approved(); let called = 0;
  s.messages.push({ id: 'busy', at: clock('08:25'), chatID: 'fixture-chat', senderID: '@muse_assistant_fixture', text: '送信に入りました' });
  s.deps.executeEntry = async (...args) => { called++; return executeEntry(...args, { dryRun: true }); };
  await watchOnce(s.state, cfg, s.deps, clock('08:30'));
  assert.equal(called, 0); assert.equal(s.state.items[s.entry.id].handoffCode, 'HANDOFF_BUSY');
  assert.equal(s.state.items[s.entry.id].status, 'approved');
  assert(!s.effects.some(e => ['post', 'inbox'].includes(e.type)));
  await watchOnce(s.state, cfg, s.deps, clock('09:29')); assert.equal(called, 0);
  await watchOnce(s.state, cfg, s.deps, clock('09:30')); assert.equal(called, 1);
});

test('notification reread finds a newly visible sent mail and suppresses the post', async () => {
  const s = await approved(); let searches = 0;
  s.deps.searchGmail = async () => ({ messages: ++searches >= 5 ? [{ id: 'arrived', at: clock('08:00'), to: s.entry.to, cc: [], labels: ['SENT'], body: s.entry.bodyText }] : [] });
  await blockEntry(s.state, s.entry.id, '一時停止', 'GATE_BLOCKED', cfg, s.deps, clock('08:01'));
  assert.equal(s.effects.filter(e => e.type === 'post').length, 0); assert.equal(s.state.items[s.entry.id].status, 'sent_verified');
});

test('watch batches simultaneous blocked notices in the same chat and exposes only the sender decision', async () => {
  const s = await approved();
  s.deps.discoverChats = async () => [];
  s.state.items.second = structuredClone({ ...s.entry, id: 'second' });
  for (const entry of itemsOf(s.state)) {
    entry.status = 'blocked'; entry.blockCode = 'SENDER_NOT_DELEGATED'; entry.from = 'undelegated@example.test';
  }
  await watchOnce(s.state, cfg, s.deps, clock('08:00'));
  const posts = s.effects.filter(e => e.type === 'post');
  assert.equal(posts.length, 1); assert.equal(posts[0].sendLedgerGate.ids.length, 2);
  assert.match(posts[0].text, /差出人 undelegated@example.test は AI から送れません。sender@example.test から送ってよいですか/);
  assert.match(posts[0].text, /（メール）/);
});

test('Messenger is not a negative NG reply, and its named source context resolves the target', async () => {
  const s = scenario({ reply: 'この文案でMessengerグループへ送って' });
  s.messages[0].text = '架空様\n\n' + s.input.bodyText;
  s.messages.push({ id: 'intro', chatID: 'fixture-chat', senderID: '@muse_assistant_fixture', at: clock('07:24'), text: 'Messengerグループ「架空チーム」へ送る文面です。' });
  s.deps.extract = async () => [{ isExternalSend: true, channel: 'mail', recipientName: '架空様', shownMessageID: 'shown', bodyVerbatim: s.messages[0].text, kind: 'full' }];
  await autoIntake(s.state, cfg, s.deps, clock('08:00'));
  const entry = itemsOf(s.state)[0]; assert.equal(entry.channel, 'messenger'); assert.equal(entry.targetName, '架空チーム');
});

test('unique verbatim body fixes an adjacent model source ID without accepting altered text', async () => {
  const s = scenario(); s.messages[0].text = '---\n' + s.input.bodyText.repeat(4) + '\n---';
  s.messages.push({ id: 'explanation', chatID: 'fixture-chat', senderID: '@muse_assistant_fixture', at: clock('07:50'), text: 'この版で送ります。' });
  s.deps.extract = async () => [{ isExternalSend: true, channel: 'mail', recipientName: '架空商事', shownMessageID: 'explanation', bodyVerbatim: s.input.bodyText.repeat(4), kind: 'full' }];
  await autoIntake(s.state, cfg, s.deps, clock('08:00'));
  assert.equal(itemsOf(s.state)[0].approval.shownMessageID, 'shown'); assert.equal(itemsOf(s.state)[0].status, 'approved');
});

test('unresolved host retry after Fuwa timeout is bounded and exhausts the ladder', async () => {
  const s = await approved(); s.entry.to = []; s.entry.addressPending = true;
  await watchOnce(s.state, cfg, s.deps, clock('08:30'));
  await watchOnce(s.state, cfg, s.deps, clock('09:30'));
  await watchOnce(s.state, cfg, s.deps, clock('10:30'));
  assert.equal(s.state.items[s.entry.id].escalations.filter(e => e.target === cfg.hostPC).length, 2);
  assert.equal(s.state.items[s.entry.id].escalations.filter(e => e.target === 'grobo').length, 1);
});

test('evidenced address resolution resumes an address block without losing the old attempt history', async () => {
  const s = await approved(); s.entry.to = []; s.entry.addressPending = true;
  await watchOnce(s.state, cfg, s.deps, clock('08:30'));
  await watchOnce(s.state, cfg, s.deps, clock('09:30'));
  s.mail.push({ id: 'history', from: 'known@example.test', to: cfg.mailboxes[0], at: clock('07:00'), labels: ['INBOX'] });
  await setAddress(s.state, s.entry.id, { to: 'known@example.test', by: 'tester' }, cfg, s.deps, clock('09:35'));
  assert.equal(s.state.items[s.entry.id].status, 'approved');
  assert(s.state.items[s.entry.id].escalations.some(e => e.target === 'grobo'));
  let called = 0; s.deps.executeEntry = async () => { called++; };
  await watchOnce(s.state, cfg, s.deps, clock('09:36')); assert.equal(called, 1);
});

test('one extraction failure does not discard successfully extracted siblings', async () => {
  const s = scenario(); s.messages[0].text = '本文の説明';
  s.messages.push({ ...s.messages[1], id: 'second-approval', at: clock('07:54') });
  s.deps.extract = async (batch, provider) => provider === 'deepseek' ? [{ error: 'temporary' }, { isExternalSend: false }]
    : (assert.equal(batch.length, 1), [{ isExternalSend: true, channel: 'mail', kind: 'instruction_only', recipientName: '架空' }]);
  await autoIntake(s.state, cfg, s.deps, clock('08:00'));
  assert.equal(s.state.pendingCandidates.length, 0); assert.equal(itemsOf(s.state).length, 1);
});

function multiRecipient(reply, confirmation) {
  const s = scenario({ reply });
  s.messages[0].text = s.input.bodyText;
  if (confirmation) s.messages.splice(1, 0, { ...s.messages[0], id: 'confirm', at: clock('07:40'), text: confirmation });
  s.register = to => registerApproval(s.state, { ...s.input, to }, cfg, s.deps, clock('08:00'));
  return s;
}

test('5社の承認は旧IDの送信済み1社を含めて5社まで。同じ提示・本文を再利用できる', async () => {
  const s = multiRecipient('RFQを5社へ送って（サンプルは発注しない）', 'この内容で、7社へ送ってよいですか');
  const first = await s.register(['first@example.test']);
  assert.equal(first.status, 'approved');
  delete s.state.items[first.id];
  delete first.approval.recipientLimit;
  Object.assign(first, { id: 'sl-20261216-10884501', status: 'sent_verified', sent: { messageId: 'sent' } });
  s.state.items[first.id] = first;
  for (let i = 2; i <= 5; i++) assert.equal((await s.register(i + '@example.test')).status, 'approved');
  assert.equal(await s.register('First <FIRST@example.test>'), first);
  const denied = await s.register('6@example.test');
  assert.equal(denied.status, 'needs_full_text');
  assert.equal(denied.statusReason, '承認の宛先数の上限（5）に達しています');
  assert.equal(itemsOf(s.state).length, 5);
  assert.deepEqual(s.effects, []);
  s.messages.push({ ...s.messages.at(-1), id: 'again', at: clock('07:58') });
  s.input.approval.approvalMessageID = 'again';
  assert.match((await s.register('first@example.test')).statusReason, /使用済み/);
});

test('件数のない承認では別宛先を保存せず、AIの一般報告の件数も使わない', async () => {
  const s = multiRecipient('送って', '候補は5社です');
  const first = await s.register(['a@example.test', 'b@example.test']);
  assert.equal(first.status, 'approved');
  assert.equal(await s.register('B@example.test, a@example.test'), first);
  const denied = await s.register('c@example.test');
  assert.equal(denied.statusReason, '承認の宛先数の上限（1）に達しています');
  assert.equal(itemsOf(s.state).length, 1);
});

test('提示と承認の間にあるAIの送信確認から漢数字を読み、削除済みの確認は使わない', async () => {
  const s = multiRecipient('送って', 'この内容で、二社（A、B）へ送ってよいですか');
  s.messages.splice(2, 0, { ...s.messages[1], id: 'deleted', at: clock('07:45'), text: '5社へ送ってよいですか', isDeleted: true });
  assert.equal((await s.register('a@example.test')).status, 'approved');
  assert.equal((await s.register('b@example.test')).status, 'approved');
  assert.equal((await s.register('c@example.test')).statusReason, '承認の宛先数の上限（2）に達しています');
  const many = multiRecipient('二十一箇所へ送って');
  assert.equal((await many.register('a@example.test')).approval.recipientLimit, 21);
});

test('同文の宛先別にゲートがIDを選び、片方を予約しても他方は1回だけ予約できる', async t => {
  const dir = temp(t), s = multiRecipient('2通送って');
  const a = await s.register('a@example.test'), b = await s.register('b@example.test');
  assert.notEqual(a.id, b.id);
  const save = async state => writeAtomic(path.join(dir, 'state.json'), JSON.stringify(state));
  await save(s.state);
  const gate = targets => judgeMail({}, { env: { SEND_LEDGER_HOME: dir }, home: dir, targets });
  const target = e => ({ to: e.to, body: e.bodyText, subject: e.subject, from: e.from });
  assert.deepEqual(gate([target(b), target(a)]).ledgerEntryIds, [b.id, a.id]);
  const reserve = id => reserveApprovals([id], { dir, deps: { save }, now: clock('08:00') });
  for (const e of [a, b]) {
    assert.equal(gate([{ ledgerEntryId: e.id }]).decision, 'pass');
    assert.deepEqual(gate([target(e)]).ledgerEntryIds, [e.id]);
    await reserve(e.id);
    assert.equal(gate([{ ledgerEntryId: e.id }]).decision, 'block');
    await assert.rejects(reserve(e.id), /使用済み/);
  }
});
