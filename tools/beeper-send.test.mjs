import { bridgeMockFetch } from './test-fixtures/send-approval/offline-http.mjs';
import { withTema } from './test-fixtures/tema-record.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeContextMarker } from './lib/send-context.mjs';
import { beeperSend } from './beeper-send.mjs';
import { buildApprovalPost } from './lib/approval-chat-watch.mjs';
import { checkPreSendReply } from './lib/pre-send-reply-check.mjs';
import { assertPreSendPass } from './lib/pre-send-marker.mjs';
import { buildKimPost as buildLedgerPost, transition as ledgerTransition } from './lib/send-ledger.mjs';
import { approved as ledgerFixture, clock as ledgerClock } from './test-fixtures/send-ledger/helpers.mjs';
import { aiTextHash } from './lib/ai-send-evidence.mjs';

test('sendLedgerGate reconstructs persisted notification and rejects a one-character edit or wrong destination', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-ledger-beeper-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { state, entry, messages } = await ledgerFixture(), now = ledgerClock('08:00');
  const cfg = JSON.parse(fs.readFileSync(new URL('../config/send-approval-gate.json', import.meta.url), 'utf8'));
  messages[1].senderID = cfg.kimSenderIDs[0];
  const blocked = ledgerTransition(entry, 'blocked', 'fixture gate refused', now);
  blocked.escalations.push({ at: now, target: 'fuwa' }); blocked.pendingNotice = { stage: 'blocked', at: now };
  state.items[entry.id] = blocked;
  const dir = path.join(home, '.claude', 'send-ledger'); fs.mkdirSync(dir, { recursive: true });
  const save = () => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state)); save();
  const text = buildLedgerPost(blocked, 'blocked', now);
  const options = { home, env: { ORGIAST_HOME: home }, chatID: entry.approval.chatID, text, sendLedgerGate: { ids: [entry.id], stages: { [entry.id]: 'blocked' } } };
  let sends = 0;
  const deps = { clock: () => new Date(now), readMessages: async () => ({ items: messages }), send: async (_chat, body) => { sends++; assert.equal(body, text); return { pendingMessageID: 'mock-ledger-notice' }; } };
  await assert.rejects(beeperSend({ ...options, text: text + '。' }, deps), /定型文/);
  await assert.rejects(beeperSend({ ...options, chatID: 'wrong' }, deps), /対象不正/);
  assert.equal(sends, 0);
  assert.equal((await beeperSend(options, deps)).ok, true); assert.equal(sends, 1);
  await assert.rejects(beeperSend(options, deps), /送信試行済み/); assert.equal(sends, 1);
  assert.match(fs.readFileSync(path.join(home, '.claude', 'reply-queue', 'beeper-send-log.jsonl'), 'utf8'), /"queueID":"send-ledger"/);
  const logged = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'reply-queue', 'beeper-send-log.jsonl'), 'utf8'));
  assert.equal(logged.textHash, aiTextHash(text)); assert.equal(logged.messageID, 'mock-ledger-notice'); assert.equal(logged.text, undefined);
  blocked.status = 'sent_verified'; save(); await assert.rejects(beeperSend(options, deps), /対象不正/);
});

const premiseLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-check-beeper-send-'));
process.env.PREMISE_LOG_DIR = premiseLogDir;
process.on('exit', () => fs.rmSync(premiseLogDir, { recursive: true, force: true }));

const cliPath = fileURLToPath(new URL('./test-fixtures/beeper-consistency-cli.mjs', import.meta.url));

test('送信前の再指示blockはexitCode 4で送信・合格マーカーを作らない', async t => {
  const home = createTempDir(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { receiptId } = setupQueue(home, 'pre-send');
  const text = '控えを2部コピーしてください', bodyFile = path.join(home, 'body.txt'); fs.writeFileSync(bodyFile, withTema(text));
  writeContextMarker({ channel: 'beeper', target: 'chat', text, latest: null, reason: 'fixture', home });
  let sends = 0;
  await assert.rejects(() => beeperSend({ home, chatID: 'chat', bodyFile, queueID: 'pre-send', receiptID: receiptId }, {
    readMessages: async () => ({ items: [] }), send: async () => { sends++; },
    preSendCheck: async ({ draft }) => checkPreSendReply({ draft, messages: [{ text: '控えは1部で大丈夫です', isSender: false }] }),
  }), error => error.exitCode === 4 && error.findings[0].code === 'QUANTITY_CONFLICT');
  assert.equal(sends, 0); assert.throws(() => assertPreSendPass({ chatID: 'chat', text, home }), { code: 'PRE_SEND_REQUIRED' });
});

async function captureContextApproval(t, { internalOptIn, registered }) {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const chatID = registered ? '!internal-test:beeper.local' : '!external-test:beeper.local';
  const { receiptId } = setupQueue(home, 'internal-opt-in');
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '一次返事', 'utf8');
  let approvalInput;
  const stop = new Error('captured');
  await assert.rejects(() => beeperSend({ home, chatID, bodyFile, queueID: 'internal-opt-in', receiptID: receiptId, internalOptIn, skipHandbackGuard: true }, {
    readMessages: async () => ({ items: [] }),
    isInternalBeeperChat: id => registered && id === chatID,
    assertContextApproved: async input => { approvalInput = input; throw stop; },
  }), error => error === stop || error?.code === 'INTERNAL_OPT_IN_NOT_INTERNAL');
  return { approvalInput, chatID };
}

test('--internal-opt-inと社内chatはcontext承認へinternalOptIn trueを渡す', async t => {
  const { approvalInput } = await captureContextApproval(t, { internalOptIn: true, registered: true });
  assert.equal(approvalInput.internalOptIn, true);
});

test('--internal-opt-inと未登録chatはINTERNAL_OPT_IN_NOT_INTERNALで停止する', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { receiptId } = setupQueue(home, 'external-opt-in');
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '一次返事', 'utf8');
  await assert.rejects(() => beeperSend({ home, chatID: '!external:beeper.local', bodyFile, queueID: 'external-opt-in', receiptID: receiptId, internalOptIn: true, skipHandbackGuard: true }, {
    readMessages: async () => ({ items: [] }), isInternalBeeperChat: () => false,
  }), error => error?.code === 'INTERNAL_OPT_IN_NOT_INTERNAL');
});

test('--internal-opt-in無しはcontext承認へinternalOptInを渡さない', async t => {
  const { approvalInput } = await captureContextApproval(t, { internalOptIn: false, registered: true });
  assert.equal(Object.hasOwn(approvalInput, 'internalOptIn'), false);
});

test('承認待ちまとめゲートは完全一致のみ送信し、改変・closedを拒否する', async t => {
  const home = createTempDir(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const reports = path.join(home, 'reports'), chatID = '!YwWznACGzuXQ7e5dcBjZ:beeper.local', now = new Date('2026-12-15T12:00:00+09:00');
  const item = id => ({ id, sourceMessageId: `source-${id}`, chatID, chatName: 'ふわ', title: id, firstSeenAt: '2026-12-15T08:00:00+09:00',
    deadlineAt: '2026-12-15T18:00:00+09:00', deadlineBasis: 'テスト', consequence: '後続が崩れる', status: 'open', stage: 3 });
  const items = [item('AW-G1'), item('AW-G2')], stateFile = path.join(reports, 'approval-chat-watch', 'state.json');
  fs.mkdirSync(path.dirname(stateFile), { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify({ items: Object.fromEntries(items.map(row => [row.id, row])) }));
  const gate = { awIds: items.map(row => row.id), stages: { 'AW-G1': 3, 'AW-G2': 3 } }, text = buildApprovalPost(items, now.getTime());
  let sends = 0;
  const deps = { clock: () => now, readMessages: async () => ({ items: items.map(row => ({ id: row.sourceMessageId, isSender: false, isDeleted: false })) }),
    send: async () => { sends++; return { pendingMessageID: `pending-${sends}` }; } };
  await beeperSend({ home, chatID, text, approvalGate: gate, env: { APPROVAL_CHAT_WATCH_REPORTS: reports } }, deps);
  await assert.rejects(() => beeperSend({ home, chatID, text: `${text}x`, approvalGate: gate, env: { APPROVAL_CHAT_WATCH_REPORTS: reports } }, deps), /定型文が一致しません/);
  items[1].status = 'resolved'; fs.writeFileSync(stateFile, JSON.stringify({ items: Object.fromEntries(items.map(row => [row.id, row])) }));
  await assert.rejects(() => beeperSend({ home, chatID, text, approvalGate: gate, env: { APPROVAL_CHAT_WATCH_REPORTS: reports } }, deps), /対象不正/);
  assert.equal(sends, 1);
});

test('承認待ちまとめゲートは元発言が2ページ目でも送信する', async t => {
  const home = createTempDir(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const reports = path.join(home, 'reports'), chatID = '!YwWznACGzuXQ7e5dcBjZ:beeper.local', now = new Date('2026-12-15T12:00:00+09:00');
  const item = { id: 'AW-PAGE-2', sourceMessageId: 'source-page-2', chatID, chatName: 'ふわ', title: 'ページ送り', firstSeenAt: '2026-12-15T08:00:00+09:00', deadlineAt: '2026-12-15T18:00:00+09:00', deadlineBasis: 'テスト', consequence: '後続が崩れる', status: 'open', stage: 3 };
  const stateFile = path.join(reports, 'approval-chat-watch', 'state.json'); fs.mkdirSync(path.dirname(stateFile), { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify({ items: { [item.id]: item } }));
  const gate = { awIds: [item.id], stages: { [item.id]: 3 } }, calls = [];
  await beeperSend({ home, chatID, text: buildApprovalPost([item], now.getTime()), approvalGate: gate, env: { APPROVAL_CHAT_WATCH_REPORTS: reports } }, {
    clock: () => now, readMessages: async (_chat, options) => { calls.push(options); return calls.length === 1
      ? { items: [{ id: 'newer', timestamp: '2026-12-15T09:00:00+09:00' }], hasMore: true, oldestCursor: 'cursor-1' }
      : { items: [{ id: item.sourceMessageId, timestamp: item.firstSeenAt, isSender: false, isDeleted: false }], hasMore: false }; },
    send: async () => ({ pendingMessageID: 'pending-page-2' }),
  });
  assert.deepEqual(calls[1], { limit: 100, cursor: 'cursor-1', direction: 'before' });
});

test('承認待ちまとめゲートは元発言が無ければ10ページで拒否する', async t => {
  const home = createTempDir(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const reports = path.join(home, 'reports'), chatID = '!YwWznACGzuXQ7e5dcBjZ:beeper.local', now = new Date('2026-12-15T12:00:00+09:00');
  const item = { id: 'AW-PAGE-10', sourceMessageId: 'missing', chatID, chatName: 'ふわ', title: '10ページ', firstSeenAt: '2026-12-15T08:00:00+09:00', deadlineAt: '2026-12-15T18:00:00+09:00', deadlineBasis: 'テスト', consequence: '後続が崩れる', status: 'open', stage: 3 };
  const stateFile = path.join(reports, 'approval-chat-watch', 'state.json'); fs.mkdirSync(path.dirname(stateFile), { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify({ items: { [item.id]: item } }));
  let calls = 0;
  await assert.rejects(() => beeperSend({ home, chatID, text: buildApprovalPost([item], now.getTime()), approvalGate: { awIds: [item.id], stages: { [item.id]: 3 } }, env: { APPROVAL_CHAT_WATCH_REPORTS: reports } }, {
    clock: () => now, readMessages: async () => ({ items: [{ id: `other-${calls}`, timestamp: '2026-12-15T09:00:00+09:00' }], hasMore: true, oldestCursor: `cursor-${++calls}` }),
  }), /元メッセージを確認できません/);
  assert.equal(calls, 10);
});

test('承認待ちまとめゲートは元発言時刻より古いページで探索を止める', async t => {
  const home = createTempDir(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const reports = path.join(home, 'reports'), chatID = '!YwWznACGzuXQ7e5dcBjZ:beeper.local', now = new Date('2026-12-15T12:00:00+09:00');
  const item = { id: 'AW-PAGE-OLD', sourceMessageId: 'missing', chatID, chatName: 'ふわ', title: '時刻停止', firstSeenAt: '2026-12-15T08:00:00+09:00', deadlineAt: '2026-12-15T18:00:00+09:00', deadlineBasis: 'テスト', consequence: '後続が崩れる', status: 'open', stage: 3 };
  const stateFile = path.join(reports, 'approval-chat-watch', 'state.json'); fs.mkdirSync(path.dirname(stateFile), { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify({ items: { [item.id]: item } }));
  let calls = 0;
  await assert.rejects(() => beeperSend({ home, chatID, text: buildApprovalPost([item], now.getTime()), approvalGate: { awIds: [item.id], stages: { [item.id]: 3 } }, env: { APPROVAL_CHAT_WATCH_REPORTS: reports } }, {
    clock: () => now, readMessages: async () => ({ items: [{ id: `other-${calls}`, timestamp: calls++ ? '2026-12-15T07:59:00+09:00' : '2026-12-15T09:00:00+09:00' }], hasMore: true, oldestCursor: `cursor-${calls}` }),
  }), /元メッセージを確認できません/);
  assert.equal(calls, 2);
});

test('空約束はチケット無しでexit 5、具体期限つき約束はゲートを通る', async t => {
  const home = createTempDir(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const chatID = '!external-empty-promise:beeper.local';
  const run = async (id, text) => {
    const { receiptId } = setupQueue(home, id);
    const bodyFile = path.join(home, `${id}.txt`); fs.writeFileSync(bodyFile, text);
    return beeperSend({ home, chatID, bodyFile, queueID: id, receiptID: receiptId, skipHandbackGuard: true }, {
      readMessages: async () => ({ items: [] }), assertContextApproved: async () => { throw Object.assign(new Error('gate passed'), { code: 'GATE_PASSED' }); },
    });
  };
  await assert.rejects(() => run('promise-p3', 'ありがとうございます。届け先の住所は確認してすぐこちらから返します。（AIが代理で送信しています）'),
    error => error.exitCode === 5 && error.result.violations.some(item => item.code === 'EMPTY_PROMISE') && !error.result.violations.some(item => item.code === 'NO_TICKET'));
  await assert.rejects(() => run('promise-n9', '届け先は本社（栃木県鹿沼市上野町281-4）でお願いします。12月12日15時までに作業届の控えをお送りします。'),
    error => error.code === 'GATE_PASSED');
});

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'beeper-send-test-'));
}

function startMockServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

function setupQueue(home, id, overrides = {}) {
  const queueDir = path.join(home, '.claude', 'reply-queue');
  fs.mkdirSync(queueDir, { recursive: true });
  const receiptId = 'rc-test-' + Math.random().toString(36).slice(2, 10);
  const now = new Date();
  const item = {
    id,
    key: `line:chat1:msg-101`,
    channel: 'line',
    thread: 'beeper:!chat1:localhost',
    message: 'msg-101',
    from: { id: 'u2', name: '相手', external: true },
    receivedAt: now.toISOString(),
    body: '質問です',
    state: 'approved',
    draft: { text: 'はい、承知しました', createdAt: now.toISOString() },
    receipt: {
      id: receiptId,
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 60000).toISOString(),
      latestMessageId: 'msg-101',
    },
    history: [{ at: now.toISOString(), state: 'approved' }],
    ...overrides,
  };
  const queue = { version: 1, items: { [id]: item } };
  fs.writeFileSync(path.join(queueDir, 'queue.json'), JSON.stringify(queue, null, 2));
  return { queueDir, receiptId, item };
}

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      env: { ...process.env, ...env, SEND_APPROVAL_GATE: 'off', PREMISE_GATE: 'off' },
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    });
    bridgeMockFetch(child);
    let stdout = '', stderr = '';
    child.stdout.on('data', c => stdout += c);
    child.stderr.on('data', c => stderr += c);
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
}

test('1. 正常送信: receipt 検証通過 → 送信 → 読み戻し成功', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-001';
  const { receiptId } = setupQueue(home, queueID);
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, 'はい、承知しました', 'utf8');
  const contextAt = new Date().toISOString();
  writeContextMarker({ channel:'beeper', target:'!chat1:localhost', text:'はい、承知しました', latest:{id:'999',at:contextAt}, reason:'OK', home });

  let sendCount = 0;
  let listCount = 0;
  const server = await startMockServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'POST' && req.url.includes('/messages')) {
      sendCount++;
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        res.end(JSON.stringify({ chatID: '!chat1:localhost', pendingMessageID: 'pending-123' }));
      });
    } else if (req.method === 'GET' && req.url.includes('/messages')) {
      listCount++;
      // 読み戻し: 送信済みメッセージが見つかる
      res.end(JSON.stringify({
        items: [
          { id: '999', chatID: '!chat1:localhost', accountID: 'line', senderID: '@kim:localhost', senderName: 'Kim', timestamp: contextAt, type: 'TEXT', text: 'はい、承知しました', isSender: true },
        ],
        hasMore: false, oldestCursor: null, newestCursor: null,
      }));
    } else {
      res.end('{}');
    }
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', receiptId,
  ], {
    BEEPER_API_BASE: `http://127.0.0.1:${port}`,
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 0);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.messageID, '999');
  assert.equal(parsed.pendingMessageID, 'pending-123');
  assert.equal(sendCount, 1);
  assert.ok(listCount >= 1);
});

test('2. receipt 無効: 期限切れ', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-002';
  setupQueue(home, queueID, {
    receipt: {
      id: 'rc-expired',
      issuedAt: new Date(Date.now() - 120000).toISOString(),
      expiresAt: new Date(Date.now() - 60000).toISOString(),
      latestMessageId: 'msg-101',
    },
  });
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '本文', 'utf8');

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', 'rc-expired', // フィクスチャの receipt.id と一致させる
  ], {
    BEEPER_API_BASE: 'http://127.0.0.1:19999',
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 4);
  assert.ok(result.stderr.includes('期限'));
});

test('3. receipt 無効: receipt ID 不一致', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-003';
  setupQueue(home, queueID); // receipt ID は auto-generated
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '本文', 'utf8');

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', 'rc-wrong-id',
  ], {
    BEEPER_API_BASE: 'http://127.0.0.1:19999',
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 4);
  assert.ok(result.stderr.includes('一致しません') || result.stderr.includes('receipt'));
});

test('4. 状態不正: queued からの送信は拒否', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-004';
  const { receiptId } = setupQueue(home, queueID, { state: 'queued', receipt: undefined });
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '本文', 'utf8');

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', receiptId,
  ], {
    BEEPER_API_BASE: 'http://127.0.0.1:19999',
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 4);
  assert.ok(result.stderr.includes('approved/edited') || result.stderr.includes('現在:'));
});

test('5. Beeper 停止: exit 2', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-005';
  const { receiptId } = setupQueue(home, queueID);
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '本文', 'utf8');

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', receiptId,
  ], {
    BEEPER_API_BASE: 'http://127.0.0.1:19998',
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 2);
  assert.ok(result.stderr.includes('起動していません') || result.stderr.includes('接続できません'));
});

test('6. レート制限: 同一チャット 3 通/時', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-006';
  const { receiptId } = setupQueue(home, queueID);
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '本文', 'utf8');

  // 過去ログ: 同一チャットに 3 通送信済み
  const logDir = path.join(home, '.claude', 'reply-queue');
  fs.mkdirSync(logDir, { recursive: true });
  const now = Date.now();
  for (let i = 0; i < 3; i++) {
    fs.appendFileSync(path.join(logDir, 'beeper-send-log.jsonl'),
      JSON.stringify({ ts: new Date(now - (i * 60000)).toISOString(), chatID: '!chat1:localhost', messageID: `msg-${i}`, queueID: `rq-old-${i}`, receiptID: 'rc-old' }) + '\n', 'utf8');
  }

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', receiptId,
  ], {
    BEEPER_API_BASE: 'http://127.0.0.1:19999',
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 1); // exit 1 from general error
  assert.ok(result.stderr.includes('上限'));
});

test('7. レート制限: 全体 20 通/時', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-007';
  const { receiptId } = setupQueue(home, queueID);
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '本文', 'utf8');

  const logDir = path.join(home, '.claude', 'reply-queue');
  fs.mkdirSync(logDir, { recursive: true });
  const now = Date.now();
  for (let i = 0; i < 20; i++) {
    fs.appendFileSync(path.join(logDir, 'beeper-send-log.jsonl'),
      JSON.stringify({ ts: new Date(now - (i * 60000)).toISOString(), chatID: `!other-${i}:localhost`, messageID: `msg-${i}`, queueID: `rq-old-${i}`, receiptID: 'rc-old' }) + '\n', 'utf8');
  }

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', receiptId,
  ], {
    BEEPER_API_BASE: 'http://127.0.0.1:19999',
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 1);
  assert.ok(result.stderr.includes('上限'));
});

test('8. 読み戻し失敗: exit 3', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-008';
  const { receiptId } = setupQueue(home, queueID);
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '読み戻せない本文', 'utf8');
  const contextAt = new Date(Date.now()-60000).toISOString();
  writeContextMarker({ channel:'beeper', target:'!chat1:localhost', text:'読み戻せない本文', latest:{id:'old-msg',at:contextAt}, reason:'OK', home });

  const server = await startMockServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'POST' && req.url.includes('/messages')) {
      res.end(JSON.stringify({ chatID: '!chat1:localhost', pendingMessageID: 'pending-456' }));
    } else if (req.method === 'GET' && req.url.includes('/messages')) {
      // 該当する送信メッセージが無い（文脈チェックにも抵触しないよう古い時刻にする）
      res.end(JSON.stringify({
        items: [
          { id: 'old-msg', chatID: '!chat1:localhost', accountID: 'line', senderID: '@other:localhost', senderName: '相手', timestamp: contextAt, type: 'TEXT', text: '以前のメッセージ', isSender: false },
        ],
        hasMore: false, oldestCursor: null, newestCursor: null,
      }));
    } else {
      res.end('{}');
    }
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', receiptId,
  ], {
    BEEPER_API_BASE: `http://127.0.0.1:${port}`,
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 3);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.uncertain, true);
});

test('9. 本文はファイルから: argv に本文を渡さない', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-009';
  setupQueue(home, queueID);
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, 'ファイルからの本文', 'utf8');

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', 'rc-wrong-id', // receipt 不一致 → Beeper 接続前に exit 4
  ], {
    BEEPER_API_BASE: 'http://127.0.0.1:19999', // down, but receipt fails first
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  // receipt の問題で exit 4 になるはず。本文がファイルから読まれたかは確認できないが、
  // 少なくとも本文が argv に含まれていないことだけ確認
  assert.equal(result.code, 4);
  assert.ok(!result.stderr.includes('ファイルからの本文'), '本文が stderr に含まれていない');
});

test('10. 文脈変化: 送信直前に相手の新着あり → exit 4・sendMessage が呼ばれない', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-010';
  const { receiptId } = setupQueue(home, queueID);
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, 'はい、承知しました', 'utf8');
  const contextAt = new Date(Date.now()-60000).toISOString();
  writeContextMarker({ channel:'beeper', target:'!chat1:localhost', text:'はい、承知しました', latest:{id:'old-msg',at:contextAt}, reason:'OK', home });

  let sendCount = 0;
  const server = await startMockServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'POST' && req.url.includes('/messages')) {
      sendCount++;
      res.end(JSON.stringify({ chatID: '!chat1:localhost', pendingMessageID: 'pending-789' }));
    } else if (req.method === 'GET' && req.url.includes('/messages')) {
      // 相手の新着（基準時刻より後）
      res.end(JSON.stringify({
        items: [
          { id: 'new-msg', chatID: '!chat1:localhost', accountID: 'line', senderID: '@other:localhost', senderName: '相手', timestamp: new Date(Date.now() + 60000).toISOString(), type: 'TEXT', text: '追加の質問です', isSender: false },
        ],
        hasMore: false, oldestCursor: null, newestCursor: null,
      }));
    } else {
      res.end('{}');
    }
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', receiptId,
  ], {
    BEEPER_API_BASE: `http://127.0.0.1:${port}`,
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 4);
  assert.ok(result.stderr.includes('context_changed'));
  assert.equal(sendCount, 0, 'sendMessage が呼ばれていないこと');
});

test('11. 文脈変化なし: 相手の古いメッセージのみ → 従来通り送信できる', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'rq-test-011';
  const { receiptId } = setupQueue(home, queueID);
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, 'はい、承知しました', 'utf8');
  const contextAt = new Date(Date.now()-60000).toISOString();
  writeContextMarker({ channel:'beeper', target:'!chat1:localhost', text:'はい、承知しました', latest:{id:'old-msg',at:contextAt}, reason:'OK', home });

  let sendCount = 0;
  let sent = false;
  const server = await startMockServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'POST' && req.url.includes('/messages')) {
      sendCount++;
      sent = true;
      res.end(JSON.stringify({ chatID: '!chat1:localhost', pendingMessageID: 'pending-abc' }));
    } else if (req.method === 'GET' && req.url.includes('/messages')) {
      if (sent) {
        // 読み戻し: 送信済みメッセージが見つかる
        res.end(JSON.stringify({
          items: [
            { id: '999', chatID: '!chat1:localhost', accountID: 'line', senderID: '@kim:localhost', senderName: 'Kim', timestamp: new Date().toISOString(), type: 'TEXT', text: 'はい、承知しました', isSender: true },
          ],
          hasMore: false, oldestCursor: null, newestCursor: null,
        }));
      } else {
        // 文脈チェック: 相手の発言は基準時刻より前のみ
        res.end(JSON.stringify({
          items: [
            { id: 'old-msg', chatID: '!chat1:localhost', accountID: 'line', senderID: '@other:localhost', senderName: '相手', timestamp: contextAt, type: 'TEXT', text: '質問です', isSender: false },
          ],
          hasMore: false, oldestCursor: null, newestCursor: null,
        }));
      }
    } else {
      res.end('{}');
    }
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;

  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--queue-id', queueID,
    '--receipt', receiptId,
  ], {
    BEEPER_API_BASE: `http://127.0.0.1:${port}`,
    BEEPER_ACCESS_TOKEN: 'test',
    ORGIAST_HOME: home,
  });
  assert.equal(result.code, 0);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.messageID, '999');
  assert.equal(sendCount, 1);
});

test('送信前ガード: 差し戻し文面は dry-run でも exit 4', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'beeper-handback-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, withTema('仮押さえ先の確認をお願いします。'), 'utf8');
  const result = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--dry-run',
  ], { ORGIAST_HOME: home, ORGIAST_HANDBACK_GUARD: '1' });
  assert.equal(result.code, 4);
  assert.match(result.stderr, /送信を止めました/);
});

test('送信前ガード: HUMAN-ONLY 付き依頼も human-ask-gate で止まり、通常文面は通る', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'beeper-handback-ok-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, withTema('[HUMAN-ONLY: 現地作業] 11/29 9:00に現場で鍵の受け取りをお願いします。'), 'utf8');
  const tagged = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--dry-run',
  ], { ORGIAST_HOME: home });
  assert.equal(tagged.code, 5);
  fs.writeFileSync(bodyFile, 'はい、承知しました', 'utf8');
  const ok = await runCli([
    '--chat', '!chat1:localhost',
    '--body-file', bodyFile,
    '--dry-run',
  ], { ORGIAST_HOME: home });
  assert.equal(ok.code, 0);
});

test('注記行を検査前に除き、no-ai-note を通過した本文だけを送る', async t => {
  const home = createTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const queueID = 'fixture-queue', chatID = 'fixture-room';
  const { receiptId } = setupQueue(home, queueID);
  const text = '承知しました。', note = '※この返信は代表の指示でAIが作成・送信しています。';
  const bodyFile = path.join(home, 'draft.txt');
  fs.writeFileSync(bodyFile, withTema(text) + '\n\n' + note + '\n');
  writeContextMarker({ channel: 'beeper', target: chatID, text, latest: null, reason: 'fixture', home });
  const directives = JSON.parse(fs.readFileSync(new URL('../config/send-directives.json', import.meta.url), 'utf8'));
  assert.match(note, new RegExp(directives.find(d => d.id === 'no-ai-note').pattern));
  const errors = t.mock.method(console, 'error', () => {});
  const sent = [];
  const result = await beeperSend({ home, queueID, chatID, receiptID: receiptId, bodyFile, env: { PREMISE_GATE: 'off' } }, {
    preSendCheck: async ({ draft }) => { assert.equal(draft, text); return { ok: true, findings: [] }; },
    consistencyDeps: { collect: async input => ({ ...input, directives }) },
    readMessages: async () => ({ items: sent.map(body => ({ id: 'fixture-id', text: body, isSender: true })) }),
    send: async (_, body) => { sent.push(body); return { pendingMessageID: 'fixture-pending' }; },
    cleanup: async () => ({}), sleep: async () => {},
  });
  assert.equal(result.ok, true);
  assert.deepEqual(sent, [text]);
  assert.deepEqual(errors.mock.calls.map(call => call.arguments), [[JSON.stringify({ autoFix: 'ai-note-removed', removed: [note] })]]);
});

for (const [status, option, header] of [
  [409, 'meetingLinkConfirmed', 'X-Meeting-Link-Confirmed'],
  [422, 'announceContentConfirmed', 'X-Announce-Content-Confirmed'],
]) test('事故106 送信前に停止し、確認理由を中継へ渡す ' + status, async t => {
  const f = JSON.parse(fs.readFileSync(new URL('./fixtures/kaizen-106/incident-20261226.json', import.meta.url)));
  const home = createTempDir(), queueID = 'meeting', chatID = 'fixture-room';
  const { receiptId } = setupQueue(home, queueID);
  const text = '12月27日のご案内です。' + (status === 409 ? f.wrongLink : f.existingLink);
  const bodyFile = path.join(home, 'draft.txt');
  fs.writeFileSync(bodyFile, withTema(text));
  const options = { home, queueID, chatID, receiptID: receiptId, bodyFile, env: { PREMISE_GATE: 'off' } };
  const postedAt = new Date().toISOString();
  const sent = [];
  const deps = {
    assertContextApproved: async () => {}, preSendCheck: async () => ({ ok: true, findings: [] }),
    consistencyCheck: async () => ({}), cleanup: async () => ({}), sleep: async () => {},
    readMessages: async () => ({ items: sent.map(() => ({ id: 'sent', text, isSender: true })) }),
    readChat: async () => ({ type: status === 409 ? 'single' : 'group' }),
    searchMessages: async () => ({ items: [{ text: '12/27 ' + f.existingLink, timestamp: postedAt }] }),
    announcementLogger: () => {},
    send: async (_, body, params, request) => { sent.push(request.headers); return { pendingMessageID: 'pending' }; },
  };
  await assert.rejects(beeperSend(options, deps), { status });
  assert.equal(sent.length, 0);
  const reason = '主催者に個別の案内を確認済み';
  assert.equal((await beeperSend({ ...options, [option]: reason }, deps)).ok, true);
  assert.equal(sent[0][header], reason);
});
