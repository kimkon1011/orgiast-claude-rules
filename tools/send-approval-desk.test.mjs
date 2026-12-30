import { requestServer } from './test-fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { findDeskApproval } from './lib/send-approval.mjs';
import { checkSendApproval, consumeApproval, consumedFile, readConsumed } from './lib/send-approval-gate.mjs';
import { fetchDeskApprovals } from './lib/desk-approvals.mjs';
import { sendMessage } from './beeper-api.mjs';
import { createGatewayServer } from './beeper-gateway.mjs';
import { writePreSendPass } from './lib/pre-send-marker.mjs';

const now = Date.parse('2026-01-02T12:00:00Z');
const iso = (minutes = 0) => new Date(now + minutes * 60000).toISOString();
const hash = s => createHash('sha256').update(s).digest('hex');
const body = '甲さん、お世話になっております。\n車の移動をお願いします。';
const second = '乙さん、お疲れ様です。\n持ち主に連絡しました。';
const note = '※代表の指示によりAIが代理で送信しています。';
const text = `■1通目 LINE「甲室」（Beeper chatID 9101、1対1）
本文全文：
${body}

添付（chatID 9102 からの写真）

■2通目 Discord「乙室」（Beeper chatID 9102）
本文全文：
${second}
${note}

送ってよいですか？`;
const card = (value = text, extra = {}) => ({ ticketId: 'T', revision: 'r', text: value,
  bodyHash: hash(value), approvedAt: iso(), ...extra });
const match = (opts = {}) => findDeskApproval({ chatIDs: ['9101'], chatTitle: '甲室', channel: 'LINE',
  body, approvals: [card()], consumed: [], now, ...opts });
const withHeader = (header, opts) => match({ approvals: [card(header + '\n' + body)], ...opts }).code;

test('A 複数通と添付の出所を区別し、AI注記を除いた本文も通す', () => {
  assert.equal(match().code, 'OK');
  for (const value of [second, second + '\n' + note]) {
    assert.equal(match({ body: value, chatIDs: [9102] }).code, 'OK');
    assert.equal(match({ body: value }).code, 'DESK_RECIPIENT_MISMATCH');
  }
  assert.equal(match({ chatIDs: ['9102'] }).code, 'DESK_RECIPIENT_MISMATCH');
  assert.equal(match({ chatIDs: ['alias', 9101] }).code, 'OK');
  assert.equal(withHeader('Chat ID=9102、CHATID：9101'), 'OK');
  assert.equal(withHeader('chatID 91010 LINE「甲室」'), 'DESK_RECIPIENT_MISMATCH');
});

test('A 空行と見出しの範囲を守り、同じ本文の全出現位置を調べる', () => {
  const value = '丙さんへ\n\n返信に毎回、番号を付けてください。';
  assert.equal(match({ chatIDs: [9103], body: value, approvals: [card('宛先：丙さん\n経路：LINE（chatID 9103）\n送信本文：\n\n' + value)] }).code, 'OK');
  for (const n of [2, 3]) assert.equal(withHeader('chatID 9101' + '\n'.repeat(n)), n === 2 ? 'OK' : 'DESK_NO_RECIPIENT');
  for (const n of [7, 8]) assert.equal(withHeader('chatID 9101' + '\n本文'.repeat(n)), n === 7 ? 'OK' : 'DESK_NO_RECIPIENT');
  const approvals = [card(`chatID 9102\n${body}\n\nchatID 9101\n${body}`)];
  for (const id of [9101, 9102]) assert.equal(match({ approvals, chatIDs: [id] }).code, 'OK');
});

test('A 本文の行境界・文字数・行末だけの正規化', () => {
  for (const value of [body.replace('車', '荷'), body.slice(1), body + '＃', ' ' + body]) {
    assert.equal(match({ body: value }).code, 'DESK_BODY_MISMATCH');
  }
  assert.equal(match({ body: '甲 乙　丙 丁 戊 己 庚' }).code, 'DESK_BODY_MISMATCH');
  assert.equal(match({ body: '\n' + body.replace('\n', ' \t\r\n') + '　\n',
    approvals: [card(text.replaceAll('\n', '　\r\n'))] }).approvalId, match().approvalId);
});

test('A 短い本文も、カードに行としてそのまま載っていれば通す。空の本文は通さない', () => {
  const reply = '承知しました。';
  const approvals = [card('宛先：甲さん　経路：LINE（chatID 9101）\n本文：\n' + reply)];
  assert.equal(match({ body: reply, approvals }).code, 'OK');
  assert.equal(match({ body: reply, approvals, chatIDs: [9102] }).code, 'DESK_RECIPIENT_MISMATCH');
  for (const value of ['', ' \n　\n', null, undefined]) assert.equal(match({ body: value }).code, 'DESK_BODY_TOO_SHORT');
});

test('A 宛先・経路の行に chatID があれば、引用元の chatID を送り先にしない', () => {
  const header = '（chatID 9102 での質問への返事です）\n宛先：甲さん　経路：LINE　chatID 9101\n本文：';
  assert.equal(withHeader(header), 'OK');
  assert.equal(withHeader(header, { chatIDs: [9102] }), 'DESK_RECIPIENT_MISMATCH');
  assert.equal(withHeader('To: 甲さん (chatID 9101)\n参考: chatID 9102', { chatIDs: [9102] }), 'DESK_RECIPIENT_MISMATCH');
  // 宛先・経路の行が無いときは、段落にある chatID のどれかと一致すればよい（同じ文面を複数の相手へ送るカード）。
  for (const id of [9101, 9102]) assert.equal(withHeader('chatID 9102 と chatID 9101 の両方へ', { chatIDs: [id] }), 'OK');
});

test('A chatID の書き方のゆれを読み、数字の一部だけの一致では通さない', () => {
  for (const header of ['ｃｈａｔＩＤ　９１０１', 'chatID（9101）', 'chatID(9101)', 'チャットID：9101', 'chatID 9101.', 'chat id #9101', 'ChatID=9101、1対1']) {
    assert.equal(withHeader(header), 'OK', header);
  }
  for (const header of ['chatID 19101', 'chatID 9101x', 'chatID 910']) assert.equal(withHeader(header), 'DESK_RECIPIENT_MISMATCH', header);
  for (const header of ['chatIDs 9101', 'ID 9101', '9101']) assert.equal(withHeader(header), 'DESK_NO_RECIPIENT', header);
});

test('A AI 注記の有無は照合と消費の ID を変えない。カード全体を本文にしても通さない', () => {
  const plain = [card('chatID 9101\n' + body)];
  const noted = match({ approvals: plain, body: body + '\n' + note });
  assert.equal(noted.code, 'OK');
  assert.equal(noted.approvalId, match({ approvals: plain }).approvalId);
  const whole = 'chatID 9101\n' + body;
  assert.equal(match({ approvals: [card(whole)], body: whole }).code, 'DESK_NO_RECIPIENT');
});

test('A 壊れたカード・台帳の形・時刻の形で例外にしない', () => {
  const broken = [null, 1, 'x', {}, { ...card(), text: 1 }, { ...card(), approvedAt: null }, { ...card(), ticketId: undefined }];
  assert.equal(match({ approvals: [...broken, card()] }).code, 'OK');
  for (const approvals of [broken, null, undefined, {}, 'x']) assert.equal(match({ approvals }).code, 'NO_DESK_APPROVAL');
  const id = match().approvalId;
  for (const consumed of [[id], new Set([id]), [{ approvalId: id }], [null, { approvalId: id }]]) {
    assert.equal(match({ consumed }).code, 'DESK_ALREADY_CONSUMED');
  }
  for (const consumed of [null, undefined, [], [{ approvalId: id + 'x' }]]) assert.equal(match({ consumed }).code, 'OK');
  for (const value of [now, new Date(now).toISOString(), new Date(now)]) assert.equal(match({ now: value }).code, 'OK');
  assert.equal(match({ chatIDs: [null, undefined, 9101, '9101'] }).approvalId, id);
});

test('A 題名は引用符内で完全一致し経路も必要。明記したIDを優先', () => {
  for (const title of ['「甲室」', '『甲室』', '“甲室”', '"甲室"']) assert.equal(withHeader('ＬＩＮＥ' + title), 'OK');
  assert.equal(withHeader('Messenger「Ａ室」', { chatTitle: ' A室 ', channel: 'facebook' }), 'OK');
  for (const header of ['LINE「甲室別館」', 'Discord「甲室」', 'LINE 甲室']) assert.equal(withHeader(header), 'DESK_NO_RECIPIENT');
  assert.equal(withHeader('LINE「甲」', { chatTitle: '甲' }), 'DESK_NO_RECIPIENT');
  assert.equal(withHeader('LINE「甲室」', { channel: '' }), 'DESK_NO_RECIPIENT');
  assert.equal(withHeader('LINE「甲室」 chatID 9102'), 'DESK_RECIPIENT_MISMATCH');
});

test('A ハッシュと承認日時、最新の合格と不合格の優先順', () => {
  for (const minutes of [-1500, -1440, 5, 10]) {
    assert.equal(match({ approvals: [card(text, { approvedAt: iso(minutes) })] }).code,
      [-1440, 5].includes(minutes) ? 'OK' : 'DESK_EXPIRED');
  }
  assert.equal(match({ now: '2026-03-02T00:00:00Z', approvals: [card(text, { approvedAt: '2026-02-30T00:00:00Z' })] }).code, 'DESK_EXPIRED');
  const old = card(text, { approvedAt: iso(-30), ticketId: 'old' });
  assert.equal(match({ approvals: [old, card()] }).ticketId, 'T');
  const approvals = [];
  for (const [item, code] of [[null, 'NO_DESK_APPROVAL'], [card(text, { bodyHash: 'bad' }), 'DESK_HASH_MISMATCH'],
    [card(text, { approvedAt: 'bad' }), 'DESK_EXPIRED'], [card('別文'), 'DESK_BODY_MISMATCH'],
    [card(body), 'DESK_NO_RECIPIENT'], [card('chatID 9102\n' + body), 'DESK_RECIPIENT_MISMATCH'], [card(), 'DESK_ALREADY_CONSUMED']]) {
    if (item) approvals.unshift(item);
    assert.equal(match({ approvals, consumed: new Set([match().approvalId]) }).code, code);
  }
});

test('A 消費は版・本文・相手ごと', () => {
  const id = match().approvalId;
  assert.equal(id, 'desk:T:r:' + hash(body).slice(0, 16) + ':9101');
  const consumed = [{ approvalId: id }];
  assert.equal(match({ consumed }).code, 'DESK_ALREADY_CONSUMED');
  assert.equal(match({ consumed, approvals: [card('chatID 9101\n' + second)], body: second }).code, 'OK');
  assert.equal(match({ consumed, approvals: [card('chatID 9102\n' + body)], chatIDs: [9102] }).code, 'OK');
});

function tempHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'));
  return home;
}
const config = { approvalChatIDs: ['review'], approvalReadLimit: 10, kimSenderIDs: ['owner'], fuwaSenderPrefix: 'agent' };
const chat = { title: '甲室', network: 'LINE', localChatID: 9101 };
const deskApprovals = async () => ({ approvals: [card()] });
function fixture(t) {
  const env = { ORGIAST_HOME: tempHome(t) };
  return { env, config, now, chatID: 'alias', text: body, readChat: async () => chat, readMessages: async () => [],
    isAiChat: () => false, isInternal: () => false, deskApprovals, consumedPath: consumedFile(env) };
}
async function check(args) {
  const result = await checkSendApproval(args);
  result.release?.();
  return result;
}

test('B 受付で通してから消費までロックし、再送を止める。ログは識別情報のみ', async t => {
  const args = fixture(t);
  const r = await checkSendApproval(args);
  assert.equal(r.ok, true);
  assert.equal(r.decision, 'pass');
  assert.equal(r.source, 'desk');
  assert.match(r.approvalId, /^desk:/);
  assert.equal((await check(args)).code, 'APPROVAL_LEDGER_FAILED');
  consumeApproval(args.consumedPath, r.approvalId, args.chatID, now);
  r.release();
  const again = await check(args);
  assert.equal(again.decision, 'block');
  assert.equal(again.desk.code, 'DESK_ALREADY_CONSUMED');
  assert.match(again.reasons.at(-1), /DESK_ALREADY_CONSUMED/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(path.dirname(args.consumedPath), 'send-approval-gate.jsonl'), 'utf8')),
    { at: iso(), code: 'DESK_APPROVAL_USED', ticketId: 'T', chatID: 'alias' });
});

test('B 同じチャットを別の ID で指しても、消費の ID は同じ（二重送信を止める）', async t => {
  const args = fixture(t);
  const first = await checkSendApproval(args);
  assert.equal(first.approvalId.endsWith(':9101'), true);
  consumeApproval(args.consumedPath, first.approvalId, args.chatID, now);
  first.release();
  const again = await check({ ...args, chatID: '9101' });
  assert.equal(again.decision, 'block');
  assert.equal(again.desk.code, 'DESK_ALREADY_CONSUMED');
});

test('B 受付の失敗、未注入、チャット読取失敗、台帳破損を区別', async t => {
  const args = fixture(t);
  const fail = async () => { throw new Error('private'); };
  const r = await check({ ...args, deskApprovals: fail });
  assert.equal(r.code, 'NO_SHOWN_BODY');
  assert.equal(r.decision, 'block');
  assert.equal(r.desk.code, 'DESK_UNAVAILABLE');
  assert.ok(!JSON.stringify(r).includes('private'));
  assert.equal((await check({ ...args, deskApprovals: undefined })).desk, undefined);
  args.readMessages = fail;
  assert.equal((await check(args)).source, 'desk');
  assert.equal((await check({ ...args, deskApprovals: async () => ({ approvals: [] }) })).code, 'APPROVAL_READ_FAILED');
  fs.writeFileSync(args.consumedPath, 'broken');
  assert.equal((await check(args)).decision, 'block');
});

test('B 既存承認、拒否、修正、対象外、切り戻しでは問い合わせない', async t => {
  const args = fixture(t);
  let calls = 0;
  args.deskApprovals = async () => { calls++; return deskApprovals(); };
  for (const [reply, code] of [['送らないで', 'REJECTED'], ['修正して', 'EDIT_REQUESTED'], ['はい', 'OK']]) {
    const readMessages = async () => [
      { id: 'a', at: iso(-2), senderID: 'agent', text: '【送信文面】宛先: 甲室 / 経路: LINE\n' + body + '\n【ここまで】' },
      { id: 'b', at: iso(-1), senderID: 'owner', text: reply },
    ];
    assert.equal((await check({ ...args, readMessages })).code, code);
  }
  for (const extra of [{ isInternal: () => true }, { isAiChat: () => true }, { chatID: 'review' },
    { env: { SEND_APPROVAL_GATE: 'off' } }, { standingPermission: 'p', permissions: [{ id: 'p', match: '甲' }] }]) {
    assert.equal((await check({ ...args, ...extra })).ok, true);
  }
  assert.equal((await check({ ...args, env: { SEND_APPROVAL_DESK: 'off' } })).code, 'NO_SHOWN_BODY');
  assert.equal(calls, 0);
});

const url = 'https://desk.example.invalid/api/worker';
function settings(home, name, value) {
  fs.writeFileSync(path.join(home, '.claude', 'telegram-desk' + name + '.env'), value);
}
test('C 未設定・不正な接続先では通信しない', async t => {
  const home = tempHome(t);
  let calls = 0;
  for (const value of ['', url.replace('https:', 'http:'), url + '/other', 'https://desk.example.invalid/?x=/api/worker']) {
    if (value) settings(home, '', 'WORKER_SECRET=fake\nWORKER_URL=' + value);
    await assert.rejects(fetchDeskApprovals({ home, fetch: () => { calls++; } }), /未設定/);
  }
  assert.equal(calls, 0);
});

test('C 2ファイルから設定を読み、権限の小さい鍵で1回だけPOSTする', async t => {
  const home = tempHome(t);
  settings(home, '', 'WORKER_SECRET=wide\nWORKER_URL=' + url);
  const calls = [];
  for (const key of ['wide', 'limited']) {
    if (key === 'limited') settings(home, '-runner', 'RUNNER_SECRET=limited');
    const result = await fetchDeskApprovals({ env: { ORGIAST_HOME: home }, fetch: async (...args) => {
      calls.push(args);
      return Response.json({ approvals: [{ ...card(), extra: url }], extra: url });
    } });
    assert.deepEqual(result, { approvals: [card()] });
    const [target, init] = calls.at(-1);
    assert.equal(target, url);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(init.body, '{"op":"sendApprovals"}');
    assert.deepEqual(init.headers, { authorization: 'Bearer ' + key, 'content-type': 'application/json' });
  }
  assert.equal(calls.length, 2);
});

test('C HTTP・JSON・応答形式と通信例外で秘密を出さない', async t => {
  const home = tempHome(t);
  settings(home, '-runner', 'RUNNER_SECRET=fake-key\nWORKER_URL=' + url);
  const bad = [{}, { approvals: {} }, { approvals: [null] }, { approvals: Array(51).fill(card()) },
    ...Object.keys(card()).map(key => ({ approvals: [card(text, { [key]: 1 })] }))];
  for (const response of [new Response(body), ...[201, 403, 500].map(status => Response.json({ approvals: [] }, { status })),
    ...bad.map(value => Response.json(value)), null]) {
    let calls = 0;
    await assert.rejects(fetchDeskApprovals({ home, fetch: async () => {
      calls++;
      if (!response) throw new Error(url + ' fake-key ' + body);
      return response;
    } }), error => !/fake-key|example|甲さん/.test(error.message));
    assert.equal(calls, 1);
  }
});

test('C 応答待ちと本文読取中の両方で打ち切る', async t => {
  const home = tempHome(t);
  settings(home, '', 'WORKER_SECRET=fake\nWORKER_URL=' + url);
  const pending = () => new Promise(() => {});
  for (const response of [pending(), { status: 200, json: pending }]) {
    let signal;
    await assert.rejects(fetchDeskApprovals({ home, timeoutMs: 15, fetch: (_, init) => {
      signal = init.signal;
      return response;
    } }), /タイムアウト/);
    assert.equal(signal.aborted, true);
  }
});

for (const gateway of [false, true]) {
  test('D ' + (gateway ? '中継' : '直送') + 'は試験時に鍵を読まず、注入時と本番配線では照合して消費する', async t => {
    const context = process.env.NODE_TEST_CONTEXT;
    assert.ok(context);
    const previous = process.env.PREMISE_GATE;
    process.env.PREMISE_GATE = 'off';
    t.after(() => {
      process.env.NODE_TEST_CONTEXT = context;
      if (previous === undefined) delete process.env.PREMISE_GATE;
      else process.env.PREMISE_GATE = previous;
    });
    let reads = 0, posts = 0;
    const read = fs.readFileSync;
    t.mock.method(fs, 'readFileSync', (file, ...args) => {
      if (/telegram-desk(-runner)?\.env$/.test(String(file))) reads++;
      return read(file, ...args);
    });
    const remote = t.mock.method(globalThis, 'fetch', async () => Response.json(await deskApprovals()));
    const fetchImpl = async (target, init) => {
      if (init.method === 'POST') { posts++; return Response.json({ pendingMessageID: 'sent' }); }
      return Response.json(target.includes('/messages') ? { items: [] } : chat);
    };
    for (const mode of ['test', 'inject', 'production']) {
      const home = tempHome(t);
      settings(home, '-runner', 'RUNNER_SECRET=fake\nWORKER_URL=' + url);
      const env = { ORGIAST_HOME: home, BEEPER_ACCESS_TOKEN: 'mock', BEEPER_API_BASE: 'https://local.example.invalid' };
      const sendApproval = { config, now, env, isInternal: () => false, isAiChat: () => false };
      if (mode === 'inject') sendApproval.deskApprovals = deskApprovals;
      if (mode === 'production') delete process.env.NODE_TEST_CONTEXT;
      const ledger = consumedFile(env);
      if (gateway) {
        const server = createGatewayServer({ gatewayToken: 'mock', getUpstreamToken: () => 'fake',
          logPath: path.join(path.dirname(ledger), 'gateway.jsonl'), humanAsk: { mode: 'off' }, sendApproval, fetchImpl });
        const response = await requestServer(server, 'https://local.example.invalid/v1/chats/alias/messages', {
          method: 'POST', headers: { authorization: 'Bearer mock' }, body: JSON.stringify({ text: body }),
        });
        assert.equal(response.status, mode === 'test' ? 403 : 200);
        if (mode === 'test') assert.equal((await response.json()).code, 'NO_SHOWN_BODY');
      } else {
        writePreSendPass({ chatID: 'alias', text: body, home });
        const sending = sendMessage('alias', body, {}, { env, sendApproval, fetchImpl });
        if (mode === 'test') await assert.rejects(sending, e => e.code === 'NO_SHOWN_BODY');
        else assert.equal((await sending).pendingMessageID, 'sent');
      }
      assert.equal(remote.mock.callCount(), mode === 'production' ? 1 : 0);
      if (mode !== 'production') assert.equal(reads, 0);
      if (mode !== 'test') assert.match(readConsumed(ledger)[0].approvalId, /^desk:/);
    }
    assert.equal(posts, 2);
  });
}
