import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isOtpAsk, askHints, extractOtp, pickOtp, buildReply, maskCode, alreadyAnswered, activeScopedApproval } from './lib/otp-relay.mjs';
import { runReplay, runTick } from './otp-relay.mjs';

const config = JSON.parse(fs.readFileSync(new URL('../config/otp-relay.json', import.meta.url), 'utf8'));
const positive = [
  '再試行が進み、認証方法をワンタイムパスワードに切り替えられました。あと一歩です。 お願い（この1点だけ）：登録メール（kimkon1011@yahoo.co.jp宛、個人Gmailへ転送されます）に届いた、JCBからの「J/Secure ワンタイムパスワード」のメールに書かれたコードを、このチャットに送ってください。届いたら即座に待機中の入力画面へ渡します。',
  '私の側の経路は尽きました（メール接続は本日上限、ブラウザのGmailサインインは保存パスワードが拒否されました）。金さんの申し出どおり、コードをお願いします。 個人Gmailに届いているJCBのメール（07:33送信）のワンタイムパスワードを送ってください。',
  'Microsoftからの6桁コードを教えていただければ、すぐに入力します。',
  '確認コードを、このチャットで送ってください',
];
const negative = [
  'コードを受け取り、即座に入力画面へ渡しました（有効期限07:43:57の直前です）。認証と予約の成立確認を進めています。',
  'いま、ブラウザ自身がGmailを開いてワンタイムパスワードを読み取り、そのまま入力画面へ入れるよう切り替えました。金さんは何もしないでください。',
  '現在の2回目はメールコード方式で進めていて、ブラウザが自分でGmailを開いて読み取り中です。金さんの操作は不要です。',
  'MyJCBアプリで承認してください：MyJCBアプリにログイン（末尾1003のカード）利用内容を確認：WEST JAPAN JR BUS、15,210円「この決済を承認する」を押す',
  'このログインは安全な保管庫に保存が無いため、このチャットに出ている入力カードに、IDとパスワードを入れてください。',
];

test('isOtpAsk recognizes all real ask variants', () => { for (const text of positive) assert.equal(isOtpAsk(text), true, text); });
test('isOtpAsk rejects reports, self-service, approvals, and credential cards', () => { for (const text of negative) assert.equal(isOtpAsk(text), false, text); });
test('isOtpAsk strips HTML before matching', () => assert.equal(isOtpAsk('<b>確認コード</b>を<br>送ってください'), true));
test('askHints identifies sender ids', () => assert.deepEqual(askHints('JCB のコードを送ってください', config.senders), ['jcb-jsecure']));

test('extractOtp parses Plaud subject', () => {
  assert.deepEqual(extractOtp({ from: '"PLAUD.AI" <no-reply@plaud.ai>', subject: '482913 is your Plaud login code', body: 'Use the verification code below to sign in to your Plaud account. 482913 This code will expire in 10 minutes', internalDate: '2026-12-13T12:19:00+09:00' }, config.senders), { code: '482913', senderId: 'plaud', receivedAt: '2026-12-13T03:19:00.000Z' });
});
test('extractOtp parses J/Secure full-width code but excludes amount and dates', () => {
  assert.deepEqual(extractOtp({ from: 'J/Secure <jsecure@jcb.co.jp>', subject: '【J/Secure】ワンタイムパスワードのお知らせ', body: 'ご利用金額：15,210円 ご利用日時：2026/12/13 07:33 ワンタイムパスワード：７３０１５２ 有効期限：07:43', internalDate: '2026-12-13T07:33:00+09:00' }, config.senders), { code: '730152', senderId: 'jcb-jsecure', receivedAt: '2026-12-12T22:33:00.000Z' });
});
test('extractOtp returns null for ambiguity, amount-only, and date-only', () => {
  assert.equal(extractOtp({ from: 'x@example.com', subject: 'コードのお知らせ', body: '確認コード 123456 または認証コード 654321', internalDate: '2026-12-13' }, config.senders), null);
  assert.equal(extractOtp({ from: 'x@example.com', subject: '明細', body: '確認した金額 15,210円', internalDate: '2026-12-13' }, config.senders), null);
  assert.equal(extractOtp({ from: 'x@example.com', subject: '確認', body: '確認日時 2026/12/13 07:33', internalDate: '2026-12-13' }, config.senders), null);
});
test('pickOtp prefers hinted recent JCB mail in window', () => {
  const selected = pickOtp([
    { code: '730152', senderId: 'jcb-jsecure', receivedAt: '2026-12-13T07:33:00+09:00' },
    { code: '482913', senderId: 'plaud', receivedAt: '2026-12-13T07:20:00+09:00' },
    { code: '111111', senderId: 'jcb-jsecure', receivedAt: '2026-12-13T06:50:00+09:00' },
  ], { askAt: '2026-12-13T07:35:08+09:00', now: '2026-12-13T07:35:40+09:00', hints: ['jcb-jsecure'], lookbackMinutes: 20 });
  assert.equal(selected.code, '730152');
});
test('reply, mask, answered and approval helpers', () => {
  assert.match(buildReply({ code: '730152', senderLabel: 'JCB J/Secure', receivedAt: '2026-12-13T07:33:00+09:00' }), /金さんは対応不要.*07:33.*730152/);
  assert.equal(maskCode('730152'), '7*****');
  assert.equal(alreadyAnswered([{ senderID: '@kimkon1011:beeper.com', text: '482913' }], config.kimSenderIDs), true);
  assert.equal(alreadyAnswered([{ senderID: '@kimkon1011:beeper.com', text: '', attachment: { id: 1 } }], config.kimSenderIDs), true);
  assert.ok(activeScopedApproval([{ scope: 'otp-relay', approver: 'kim', source: 'm1', approvedAt: '2026-12-13T00:00:00Z' }], 'otp-relay', '2026-12-13T01:00:00Z'));
});

const ask = { id: 'ask1', chatID: '!4Oeb6dskfVFWFMPzQOvK:beeper.local', senderName: 'ふわ', senderID: '@meta', timestamp: '2026-12-13T07:35:08+09:00', text: positive[0] };
const mail = { mailbox: 'kim@orgiast.jp', from: 'J/Secure <jsecure@jcb.co.jp>', subject: '【J/Secure】ワンタイムパスワードのお知らせ', body: 'ワンタイムパスワード：７３０１５２', internalDate: '2026-12-13T07:33:00+09:00' };
const approval = { scope: 'otp-relay', to: '*', approver: 'kim', approvedAt: '2026-12-13T07:30:00+09:00', source: 'm0' };
const replay = (overrides = {}, env = {}) => runReplay({ now: '2026-12-13T07:35:40+09:00', messages: [ask], mails: [mail], approvals: [approval], ...overrides }, { config, env });

test('replay sends the incident reply with approval', async () => {
  const result = await replay(); assert.equal(result.decision, 'sent'); assert.match(result.reply, /金さんは対応不要/); assert.match(result.reply, /730152/);
});
test('CLI replay resolves repository files outside the repository cwd', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'otp-relay-cwd-'));
  const cli = fileURLToPath(new URL('./otp-relay.mjs', import.meta.url));
  const fixture = fileURLToPath(new URL('./fixtures/otp-relay/incident-20261213.json', import.meta.url));
  try {
    const output = execFileSync(process.execPath, [cli, 'replay', '--file', fixture], { cwd, encoding: 'utf8' });
    assert.equal(JSON.parse(output).decision, 'sent');
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
});
test('replay without approval or with OTP_RELAY off would send', async () => {
  assert.equal((await replay({ approvals: [] })).decision, 'would_send');
  assert.equal((await replay({}, { OTP_RELAY: 'off' })).decision, 'would_send');
});
test('replay remains pending then becomes not_found with mailbox route', async () => {
  const pending = await replay({ mails: [] }); assert.equal(pending.decision, 'pending'); assert.equal(pending.routes[0].id, 'kim@orgiast.jp');
  const expired = await replay({ now: '2026-12-13T07:45:08+09:00', mails: [] }); assert.equal(expired.decision, 'not_found');
});
test('replay closes when Kim answered after the ask', async () => {
  const result = await replay({ messages: [ask, { id: 'kim1', chatID: ask.chatID, senderName: '金', senderID: '@kimkon1011:beeper.com', timestamp: '2026-12-13T07:36:21+09:00', text: '482913' }] });
  assert.equal(result.decision, 'answered_by_kim');
});

test('tick never persists or prints a raw code and sends the same ask once', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otp-relay-test-'));
  const home = path.join(root, 'home'), reports = path.join(root, 'reports-out');
  const sent = [];
  const deps = {
    config, home, gbReports: reports, now: '2026-12-13T07:35:40+09:00', approvals: [approval], env: {},
    searchMessages: async () => ({ messages: [ask] }), listMessages: async () => ({ messages: [ask] }),
    gmailSearch: async () => [mail], sendMessage: async (...args) => { sent.push(args); },
  };
  try {
    const first = await runTick(deps); const second = await runTick(deps);
    assert.equal(first[0].decision, 'sent'); assert.equal(second.length, 0); assert.equal(sent.length, 1);
    const state = fs.readFileSync(path.join(home, '.claude', 'otp-relay', 'state.json'), 'utf8');
    const ledger = fs.readFileSync(path.join(reports, 'otp-relay', '2026-12-13.jsonl'), 'utf8');
    assert.doesNotMatch(state, /730152/); assert.doesNotMatch(ledger, /730152/); assert.doesNotMatch(JSON.stringify(first), /730152/);
    assert.match(state, /7\*\*\*\*\*/); assert.match(ledger, /7\*\*\*\*\*/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('tick ignores asks after now', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otp-relay-test-'));
  try {
    const futureAsk = { ...ask, id: 'future-ask', timestamp: '2026-12-13T07:39:42+09:00' };
    const result = await runTick({
      config, home: path.join(root, 'home'), gbReports: path.join(root, 'reports-out'), now: '2026-12-13T07:36:00+09:00', dryRun: true,
      searchMessages: async () => ({ messages: [futureAsk] }),
    });
    assert.deepEqual(result, []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('tick does not count Kim answers after now as already answered', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otp-relay-test-'));
  try {
    const futureAnswer = { id: 'kim-future', chatID: ask.chatID, senderName: '金', senderID: '@kimkon1011:beeper.com', timestamp: '2026-12-13T07:42:36+09:00', text: '482913' };
    const result = await runTick({
      config, home: path.join(root, 'home'), gbReports: path.join(root, 'reports-out'), now: '2026-12-13T07:36:00+09:00', dryRun: true,
      searchMessages: async () => ({ messages: [ask] }), listMessages: async () => ({ messages: [ask, futureAnswer] }),
      gmailSearch: async () => [mail],
    });
    assert.equal(result[0].decision, 'would_send');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('tick does not select mail received after now', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otp-relay-test-'));
  try {
    const futureMail = { ...mail, internalDate: '2026-12-13T07:37:00+09:00' };
    const result = await runTick({
      config, home: path.join(root, 'home'), gbReports: path.join(root, 'reports-out'), now: '2026-12-13T07:36:00+09:00', dryRun: true,
      searchMessages: async () => ({ messages: [ask] }), listMessages: async () => ({ messages: [ask] }),
      gmailSearch: async () => [futureMail],
    });
    assert.equal(result[0].decision, 'pending');
    assert.equal(result[0].routes[0].status, 'not_found');
    assert.equal(result[0].senderId, undefined);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
