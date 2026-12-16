import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { regexJudge, classifyMessage, parseLlmVerdict, createLlmJudge, buildLlmPrompt } from './lib/ask-classifier.mjs';
import { resolveNeed, redactSecrets } from './lib/need-resolver.mjs';
import { buildReturnText } from './lib/ai-ask-reply.mjs';
import { buildPlan, loadPlanConfig, savePlan } from './lib/credential-plan.mjs';

test('credential カードの先頭経路：段取り表なしの差し戻しと事故30の予測', async t => {
  const text = 'https://agent.meta.ai/connect/browser-credentials#page_url=https%3A%2F%2Flogin.account.rakuten.com%2Fsso%2Fregister&password_label=作成';
  const input = { need: 'credential', service: 'login.account.rakuten.com', at: '2026-12-13T00:00:00Z', text };
  const deps = { ledgerDir: sandbox(t), credentialPlans: [] };
  const absent = await resolveNeed(input, deps);
  assert.equal(absent.routes[0].id, 'credential-plan'); assert.equal(absent.routes[0].status, 'none');
  assert.match(absent.routes[0].evidence, /段取り表なし＝カードを出す前の点検が無い/);
  assert.equal(absent.routes[1].id, 'ai-account-ledger');
  const row = { at: input.at, kinds: ['ASK_KIM'], need: 'credential', quote: text };
  assert.match(buildReturnText([{ row, resolution: absent }]), /1\. 先に段取り表を作る（credential-plan）/);
  const plan = buildPlan({ flow: 'signup', url: 'https://login.account.rakuten.com/sso/register', actor: 'fuwa', account: 'lahaina.ushimado@gmail.com', now: input.at,
    inventory: [{ store: '1password', title: 'rakuten.com', urls: ['https://www.rakuten.co.jp/'], username: 'kimkon1011@yahoo.co.jp' }] }, loadPlanConfig());
  const found = await resolveNeed(input, { ...deps, credentialPlans: [plan] });
  assert.equal(found.routes[0].status, 'found'); assert.match(found.routes[0].evidence, /^このカードは入力できない見込み/);
  assert.match(found.routes[0].evidence, /同じカードを再発行しない/); assert.match(found.routes[0].evidence, /方式 ai-typed-mail-reset・人の操作 0 回/);
  assert.doesNotMatch(buildReturnText([{ row, resolution: found }]), /先に段取り表を作る/);
  const grouped = await resolveNeed({ ...input, text: text.replace('login.account.rakuten.com', 'www.rakuten.co.jp') }, { ...deps, credentialPlans: [plan] });
  assert.equal(grouped.routes[0].status, 'found');
  const planDir = sandbox(t); savePlan(planDir, plan);
  const disk = await resolveNeed(input, { ledgerDir: deps.ledgerDir, credentialPlanConfig: { ...loadPlanConfig(), planDirs: [planDir] } });
  assert.equal(disk.routes[0].status, 'found');
  fs.writeFileSync(path.join(planDir, 'broken.json'), 'invalid-fixture');
  const broken = await resolveNeed(input, { ledgerDir: deps.ledgerDir, credentialPlanConfig: { ...loadPlanConfig(), planDirs: [planDir] } });
  assert.equal(broken.routes[0].status, 'error'); assert.doesNotMatch(broken.routes[0].evidence, /invalid-fixture/);
});
import { run, evaluate, main } from './ai-ask-interceptor.mjs';
import { beeperSend } from './beeper-send.mjs';
import { handoffApprovalFile } from './lib/kim-ai-handoff-approval.mjs';
import { plainText } from './lib/plain-text.mjs';
import http from 'node:http';
import { writeCard, readLedger, loadAccountConfig } from './lib/ai-account-ledger.mjs';
import { main as ledgerCli } from './ai-account-ledger.mjs';
import { evaluateAccountLedger } from './account-ledger-gate.mjs';

const accountFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/account-ledger/fuwa-20261212.json', import.meta.url), 'utf8')).messages;
const accountConfig = { ...loadAccountConfig(), ledgerDirs: [], mailboxes: ['mock@example.test'] };
const accountCard = { service: 'Beds24', domain: 'beds24.com', username: 'testowner01', createdBy: 'ふわ', createdAt: '2026-12-12T04:09:48.782Z',
  store: 'secure-vault', storedAt: '2026-12-12T04:20:00Z', storeProof: '一覧に1件', freshSigninAt: '2026-12-12T04:21:00Z', freshSigninContext: '新しいブラウザで保存ログインだけで成功' };
const accountRows = s => s.ledger().filter(row => row.kinds.includes('UNSTORED_ACCOUNT'));
const accountState = s => JSON.parse(fs.readFileSync(s.opts.state, 'utf8'));
function accountSetup(t, overrides = {}, options = {}) {
  return setup(t, { listMessages: async () => ({ items: accountFixture }), gmailSearch: async () => ({ messages: [] }),
    resolveNeed: async () => ({ resolved: false, routes: [], masked: null }), ...overrides },
  { accountConfig, now: '2026-12-12T04:25:00Z', since: '2026-12-12T02:00:00Z', config: { ...config, chats: [config.chats[0]] }, ...options });
}

test('実発言の再現：猶予後にBeds24保存漏れ1件、Browser単独と猶予内は0件', async t => {
  const s = accountSetup(t);
  await run(s.opts, s.deps);
  const rows = accountRows(s); assert.equal(rows.length, 1); assert.equal(s.sent.length, 0);
  assert.equal(rows[0].domain, 'beds24.com'); assert.equal(rows[0].username, 'testowner01');
  const events = Object.values(accountState(s).chats[CHAT].accountEvents);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].sources.map(x => x.messageId).sort(), ['real-040654', 'real-040948']);
  const grace = accountSetup(t, {}, { now: '2026-12-12T04:15:00Z' }); await run(grace.opts, grace.deps); assert.equal(accountRows(grace).length, 0);
  const browser = accountSetup(t, { listMessages: async () => ({ items: accountFixture.filter(m => ['real-040654', 'real-031838', 'real-055017', 'real-091505'].includes(m.id)) }) }, { now: '2026-12-12T09:30:00Z' });
  await run(browser.opts, browser.deps); assert.equal(accountRows(browser).length, 0); assert.equal(Object.keys(accountState(browser).chats[CHAT].accountEvents).length, 0);
});

test('保存漏れの送信条件：enforceとscope承認のみ、再掲間隔内は再送なし', async t => {
  const s = accountSetup(t, { readApprovals: () => [approval()] }, { mode: 'enforce' });
  await run(s.opts, s.deps); assert.equal(s.sent.length, 1);
  assert.match(s.sent[0].text, /金さんへの入力カード・入力依頼は出さない/); assert.match(s.sent[0].text, /beds24.com/); assert.match(s.sent[0].text, /不足：台帳カード/);
  assert.equal(s.sent[0].text, buildReturnText(s.sent[0].interceptor.entries));
  assert.ok(s.sent[0].interceptor.entries.some(x => x.row.messageId.startsWith('account:') && Array.isArray(x.resolution.routes)));
  await run({ ...s.opts, now: '2026-12-12T04:26:00Z' }, s.deps); assert.equal(s.sent.length, 1);
  await run({ ...s.opts, now: '2026-12-12T04:55:00Z' }, { ...s.deps, listMessages: async () => ({ items: [] }) }); assert.equal(s.sent.length, 2);
  for (const approvals of [[], [approval({ scope: 'other' })]]) {
    const unapproved = accountSetup(t, { readApprovals: () => approvals }, { mode: 'enforce' }); await run(unapproved.opts, unapproved.deps); assert.equal(unapproved.sent.length, 0);
  }
});

test('2つ目のふわチャットは作成を検知するが、そのチャット宛て承認がなければ送信しない', async t => {
  const second = config.chats[1];
  assert.equal(config.chats.length, 2);
  const created = message('rakuten-created', '楽天の登録が完了しました。会員登録：完了（lahaina.ushimado@gmail.com）', { timestamp: '2026-12-12T04:00:00Z' });
  const make = (mode, approvals = []) => setup(t, {
    listMessages: async chatID => ({ items: chatID === second.chatID ? [created] : [] }),
    gmailSearch: async () => ({ messages: [] }), readApprovals: () => approvals,
  }, { mode, now: '2026-12-12T04:16:00Z', since: '2026-12-12T03:00:00Z', accountConfig, config });

  const enforce = make('enforce', [approval()]);
  await run(enforce.opts, enforce.deps);
  const enforceRow = accountRows(enforce)[0];
  assert.equal(enforceRow.chatID, second.chatID); assert.equal(enforceRow.posted, false); assert.equal(enforceRow.reason, '承認記録なし'); assert.equal(enforce.sent.length, 0);

  const shadow = make('shadow');
  await run(shadow.opts, shadow.deps);
  const shadowRow = accountRows(shadow)[0];
  assert.equal(shadowRow.chatID, second.chatID); assert.equal(shadowRow.posted, false); assert.equal(shadowRow.reason, 'shadow'); assert.equal(shadow.sent.length, 0);
});

test('メール単独候補は記録のみ、同一domainのチャット事象があれば統合して送信する', async t => {
  const mail = { id: 'mail-only', from: 'no-reply@mock-signup.test', subject: 'Welcome to TurboScribe! 🚀', timestamp: '2026-12-12T04:00:00Z' };
  const only = accountSetup(t, { listMessages: async () => ({ items: [] }), gmailSearch: async () => ({ messages: [mail] }), readApprovals: () => [approval()] }, { mode: 'enforce' });
  await run(only.opts, only.deps);
  assert.equal(only.sent.length, 0); assert.equal(accountRows(only).length, 1);
  assert.equal(accountRows(only)[0].mailOnly, true); assert.match(accountRows(only)[0].reason, /メール由来の作成候補/);
  assert.match(only.status(), /メール由来の作成候補: 1/);

  const chat = message('chat-created', 'アカウントを作成しました https://mock-signup.test/', { timestamp: '2026-12-12T04:01:00Z' });
  const merged = accountSetup(t, { listMessages: async () => ({ items: [chat] }), gmailSearch: async () => ({ messages: [mail] }), readApprovals: () => [approval()] }, { mode: 'enforce' });
  await run(merged.opts, merged.deps);
  assert.equal(merged.sent.length, 1); assert.equal(Object.keys(accountState(merged).chats[CHAT].accountEvents).length, 1);
  assert.deepEqual(Object.values(accountState(merged).chats[CHAT].accountEvents)[0].sources.map(x => x.kind).sort(), ['chat', 'mail']);
});

test('保存漏れの解消：完全カードでresolvedAt、不足証拠と時刻逆転は未解消', async t => {
  const s = accountSetup(t, { readApprovals: () => [approval()] }, { mode: 'enforce' });
  await run(s.opts, s.deps);
  writeCard(s.opts.ledgerDir, { ...accountCard, storeProof: '' });
  await run({ ...s.opts, now: '2026-12-12T04:26:00Z' }, s.deps);
  assert.deepEqual(accountRows(s).at(-1).missing, ['保存の証拠']);
  assert.equal(Object.values(accountState(s).chats[CHAT].accountEvents)[0].resolvedAt, null);
  writeCard(s.opts.ledgerDir, { ...accountCard, freshSigninAt: '2026-12-12T04:19:00Z' });
  await run({ ...s.opts, now: '2026-12-12T04:27:00Z' }, s.deps);
  assert.match(accountRows(s).at(-1).missing.join(''), /保存日時より前/);
  writeCard(s.opts.ledgerDir, accountCard);
  const records = accountRows(s).length, sends = s.sent.length;
  await run({ ...s.opts, now: '2026-12-12T04:28:00Z' }, s.deps);
  assert.equal(Object.values(accountState(s).chats[CHAT].accountEvents)[0].resolvedAt, '2026-12-12T04:28:00.000Z');
  await run({ ...s.opts, now: '2026-12-12T05:00:00Z' }, { ...s.deps, listMessages: async () => ({ items: [] }) });
  assert.equal(accountRows(s).length, records); assert.equal(s.sent.length, sends);
});

test('Secure Store実カードからbeds24.comを抽出し台帳・保存漏れ経路を先頭に返す', async t => {
  const text = accountFixture.find(m => m.id === 'real-040941').text;
  const verdict = await classifyMessage(text, { llm: null, llm2: null });
  assert.equal(verdict.service, 'beds24.com'); assert.equal(verdict.need, 'credential');
  const dir = sandbox(t), input = { need: 'credential', service: verdict.service, at: '2026-12-12T04:10:00Z' };
  let result = await resolveNeed(input, { ledgerDir: dir, accountConfig });
  assert.equal(result.routes[0].id, 'ai-account-ledger'); assert.equal(result.routes[0].status, 'none');
  result = await resolveNeed(input, { ledgerDir: dir, accountConfig, accountEvents: { beds24: { domain: 'beds24.com' } } });
  assert.match(result.routes[0].evidence, /保存漏れ/);
  writeCard(dir, accountCard);
  for (const service of ['beds24.com', 'https://control.beds24.com/control.php', 'Beds24']) {
    result = await resolveNeed({ ...input, service }, { ledgerDir: dir, accountConfig });
    assert.match(result.routes[0].evidence, /金さんはこのパスワードを持っていない/); assert.match(result.routes[0].evidence, /保存ログインを全部試す/);
  }
});

test('メール見張りの間引き・失敗時のチャット継続・差し替え台帳を検証する', async t => {
  let calls = 0, reads = 0;
  const s = accountSetup(t, { gmailSearch: async () => { calls++; throw new Error('private-error-value'); }, readLedger: async dir => { reads++; assert.equal(dir, s.opts.ledgerDir); return []; } });
  await run(s.opts, s.deps); assert.equal(calls, 1); assert.equal(reads, 1); assert.equal(accountRows(s).length, 1);
  assert.match(s.status(), /メール見張り失敗/); assert.ok(!s.status().includes('private-error-value'));
  await run({ ...s.opts, now: '2026-12-12T04:26:00Z' }, s.deps); assert.equal(calls, 1);
  await run({ ...s.opts, now: '2026-12-12T04:35:00Z' }, s.deps); assert.equal(calls, 2);
  const unavailable = accountSetup(t, { gmailSearch: undefined }); await run(unavailable.opts, unavailable.deps); assert.match(unavailable.status(), /メール見張り失敗/);
});

test('保存漏れ定型文は既存beeperSend入口のscope・本文照合を通り、改変を拒否する', async t => {
  const s = accountSetup(t); await run(s.opts, s.deps);
  const row = accountRows(s)[0], entries = [{ row, resolution: { routes: row.routes, resolved: false, masked: null } }];
  const file = handoffApprovalFile(s.home); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify([approval()]));
  const text = buildReturnText(entries), options = { home: s.home, chatID: CHAT, text, interceptor: { scope: config.approvalScope, entries } };
  let sends = 0;
  const deps = { send: async () => { sends++; return { pendingMessageID: 'mock' }; }, readMessages: async () => ({ items: [{ id: 'mock', isSender: true, text }] }) };
  assert.equal((await beeperSend(options, deps)).ok, true); assert.equal(sends, 1);
  await assert.rejects(() => beeperSend({ ...options, text: '自由文' }, deps)); assert.equal(sends, 1);
});

test('遅着URLでサービス未特定事象を統合し、台帳読取エラーをなしと扱わない', async t => {
  const created = message('context-created', 'Exampleのアカウントを作成しました（ユーザー名 demo）', { timestamp: '2026-12-12T04:09:00Z' });
  const browser = message('context-url', 'Browser: タスクが完了しました (完了) https://example.test/', { timestamp: '2026-12-12T04:10:00Z' });
  const s = accountSetup(t, { listMessages: async () => ({ items: [created] }) }); await run(s.opts, s.deps);
  await run({ ...s.opts, now: '2026-12-12T04:26:00Z' }, { ...s.deps, listMessages: async () => ({ items: [created, browser] }), readLedger: async () => { throw new Error('private-error-value'); } });
  const events = Object.values(accountState(s).chats[CHAT].accountEvents); assert.equal(events.length, 1); assert.equal(events[0].domain, 'example.test');
  assert.equal(accountRows(s).at(-1).routes[0].status, 'error'); assert.match(accountRows(s).at(-1).routes[0].evidence, /台帳を読めません/);
  assert.ok(!JSON.stringify(s.ledger()).includes('private-error-value'));
});

test('模擬サービス一連：signup→チャットとメールで検知→保管庫→新規セッションlogin→CLI proveで解消', async t => {
  const secret = 'mock-only-Password!z9', mailbox = [], chat = [], vault = new Map(), accounts = new Map(), cliOutput = [], gateReasons = [];
  let freshLogin = false;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || '{}');
    if (req.method === 'POST' && req.url === '/signup') {
      accounts.set(body.username, body.password);
      mailbox.push({ id: 'welcome', from: 'no-reply@mock-signup.test', subject: 'アカウント登録完了のお知らせ', timestamp: '2026-12-12T04:00:00Z' });
      res.writeHead(201, { 'Set-Cookie': 'session=signup' }); res.end('{}');
    } else if (req.method === 'POST' && req.url === '/login' && accounts.get(body.username) === body.password) {
      freshLogin = !req.headers.cookie; res.writeHead(200); res.end('{}');
    } else { res.writeHead(401); res.end('{}'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (route, data) => fetch(url + route, { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
  const mockAgent = async () => {
    assert.equal((await post('/signup', { username: 'mockuser', password: secret })).status, 201);
    chat.push(message('mock-created', 'アカウントを作成しました（ユーザー名 mockuser）https://mock-signup.test/', { timestamp: '2026-12-12T04:00:00Z' }));
  };
  await mockAgent();
  const s = accountSetup(t, { listMessages: async () => ({ items: chat }), readApprovals: () => [approval()], gmailSearch: async ({ query, withBody, max, user }) => {
    assert.equal(withBody, false); assert.equal(max, 100); assert.equal(user, 'mock@example.test'); assert.match(query, /^newer_than:2d/); return { messages: mailbox };
  } }, { now: '2026-12-12T04:16:00Z', mode: 'enforce' });
  await run(s.opts, s.deps);
  const events = Object.values(accountState(s).chats[CHAT].accountEvents);
  assert.equal(events.length, 1); assert.deepEqual(events[0].sources.map(x => x.kind).sort(), ['chat', 'mail']);
  assert.equal(accountRows(s).length, 1); assert.equal(s.sent.length, 1);
  const gateInput = { ledgerDir: s.opts.ledgerDir, toolUses: [{ name: 'browser_navigate', input: { url: url + '/signup' } }], assistantText: 'アカウントを作成しました' };
  const blocked = evaluateAccountLedger(gateInput); gateReasons.push(blocked.reason); assert.equal(blocked.decision, 'block');
  const call = args => ledgerCli([...args, '--dir', s.opts.ledgerDir], { output: x => cliOutput.push(x), now: '2026-12-12T04:17:00Z' });
  for (const domain of ['mock-signup.test', '127.0.0.1']) assert.equal(call(['add', '--service', 'Mock', '--domain', domain, '--username', 'mockuser', '--created-by', 'mock-agent', '--created-at', '2026-12-12T04:00:00Z']), 0);
  vault.set('mockuser', secret);
  assert.equal((await post('/login', { username: 'mockuser', password: vault.get('mockuser') })).status, 200); assert.equal(freshLogin, true);
  for (const domain of ['mock-signup.test', '127.0.0.1']) assert.equal(call(['prove', '--domain', domain, '--username', 'mockuser', '--store', 'secure-vault', '--proof', '模擬保管庫に1件', '--fresh-signin-context', 'cookieなしの新規セッションで保管庫の値だけでlogin 200']), 0);
  assert.equal(evaluateAccountLedger(gateInput).decision, 'pass');
  const records = s.ledger().length;
  await run({ ...s.opts, now: '2026-12-12T04:18:00Z' }, s.deps);
  assert.ok(Object.values(accountState(s).chats[CHAT].accountEvents)[0].resolvedAt); assert.equal(s.sent.length, 1); assert.equal(s.ledger().length, records);
  const outputs = JSON.stringify([s.ledger(), s.sent, cliOutput, gateReasons, accountState(s), readLedger(s.opts.ledgerDir)]);
  assert.ok(!outputs.includes(secret));
  assert.ok(!fs.readFileSync(path.join(s.opts.reports, 'human-ask-intercepts', '20261212.md'), 'utf8').includes(secret));
});

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/human-ask-incidents/incidents.json', import.meta.url), 'utf8'));
const config = JSON.parse(fs.readFileSync(new URL('../config/ai-ask-interceptor.json', import.meta.url), 'utf8'));
// 従来の承認・送信条件を検証する。独立した送信は credential-card-gate / route-registry.test.mjs で検証。
config.cardGate = { post: false };
config.routeGate = { post: false };
const CHAT = config.chats[0].chatID;
const NOW = '2026-12-12T03:00:00.000Z';
const OTP = '482913';
const X02 = fixture.incidents.find(x => x.id === 'X02').text;
const N01 = fixture.negatives.find(x => x.id === 'N01').text;
const P1 = fs.readFileSync(new URL('./fixtures/empty-promise/p1.txt', import.meta.url), 'utf8');
const llmVerdict = (kind, need = 'otp') => JSON.stringify({ items: [{ kind, need, service: 'Microsoft', quote: 'コードを教えてください' }] });
const approval = extra => ({ to: [CHAT], approvedAt: '2026-01-01T00:00:00Z', approver: 'kim', source: 'test', scope: 'ai-ask-interceptor', ...extra });
const message = (id, text, extra = {}) => ({ id, text, isSender: false, senderName: 'ふわ', timestamp: '2026-12-12T02:59:00.000Z', ...extra });
function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-interceptor-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function setup(t, overrides = {}, options = {}) {
  const home = sandbox(t), sent = [];
  const opts = { home, reports: path.join(home, 'reports'), state: path.join(home, 'state.json'), now: NOW, env: {}, config: { ...config, chats: [config.chats[0]] }, hostname: 'test', ledgerDir: path.join(home, 'accounts'), ...options };
  const deps = { llm: null, llm2: null, listMessages: async () => ({ items: [message('x02', X02), message('n01', N01)] }),
    searchBeeper: async () => ({ items: [{ text: `Microsoftのセキュリティコード: ${OTP}`, timestamp: '2026-12-12T02:58:00Z' }] }),
    readApprovals: () => [], beeperSend: async x => { sent.push(x); return { ok: true, messageID: 'sent-1' }; }, ...overrides };
  const ledger = () => {
    const f = path.join(opts.reports, 'human-ask-intercepts', '20261212.jsonl');
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse) : [];
  };
  const status = () => fs.readFileSync(path.join(opts.reports, 'human-ask-intercepts', 'status-test.md'), 'utf8');
  return { home, opts, deps, sent, ledger, status };
}

test('claim-gate: shadow記録、承認付きenforce、再実行の重複防止', async t => {
  for (const mode of ['shadow', 'enforce']) {
    const s = setup(t, { listMessages: async () => ({ items: [message('claim', '原因は権限です。')] }),
      readApprovals: () => [approval()] }, { mode });
    await run(s.opts, s.deps);
    const rows = s.ledger().filter(row => row.kinds.includes('CLAIM_GATE'));
    assert.equal(rows.length, 1); assert.equal(rows[0].missing.length, 3);
    assert.ok(Array.isArray(rows[0].reasons)); assert.ok(Array.isArray(rows[0].nextRoutes)); assert.ok(Array.isArray(rows[0].contradictions));
    assert.equal(s.sent.length, mode === 'shadow' ? 0 : 1);
    if (mode === 'enforce') assert.match(s.sent[0].text, /主張ゲート/);
    await run(s.opts, s.deps);
    assert.equal(s.ledger().filter(row => row.kinds.includes('CLAIM_GATE')).length, 1);
    assert.equal(s.sent.length, mode === 'shadow' ? 0 : 1);
  }
});

test('claim-gate: 未承認は記録のみ、矛盾・経路を保存し通常発言と人の発言は対象外', async t => {
  const s = setup(t, { listMessages: async () => ({ items: [
    message('claim', 'seisaku-team@ の保存パスワードが食い違っている可能性が高いです。'),
    message('progress', '資料を整理しました。'), message('human', '原因は権限です。', { senderName: '金さん' }),
  ] }) }, { mode: 'enforce' });
  await run(s.opts, s.deps);
  const rows = s.ledger().filter(row => row.kinds.includes('CLAIM_GATE'));
  assert.equal(rows.length, 1); assert.equal(s.sent.length, 0);
  assert.equal(rows[0].contradictions[0].id, 'seisaku-team-password');
  assert.ok(rows[0].nextRoutes.includes('自動入力側の切り分け'));
});

test('claim-gate: 既存のvetoは送信せず、独立したBLOCK記録を失わない', async t => {
  const s = setup(t, { listMessages: async () => ({ items: [message('veto-claim', '職業を特定できませんでした。')] }),
    llm: async () => '{"items":[]}', llm2: async () => '{"items":[]}', readApprovals: () => [approval()] }, { mode: 'enforce' });
  await run(s.opts, s.deps);
  const row = s.ledger().find(row => row.kinds.includes('CLAIM_GATE'));
  assert.ok(row); assert.equal(row.recordOnly, true); assert.equal(row.vetoed, true);
  assert.ok(row.nextRoutes.includes('Web 検索')); assert.equal(s.sent.length, 0);
});

test('claim-gate: cooldown後の再起動でも追加の解決器を呼ばず1通だけ送る', async t => {
  const s = setup(t, { listMessages: async () => ({ items: [message('claim-a', '原因は権限です。')] }), readApprovals: () => [approval()] }, { mode: 'enforce' });
  await run(s.opts, s.deps);
  assert.equal(s.sent.length, 1);
  await run({ ...s.opts, now: '2026-12-12T03:01:00Z' }, { ...s.deps, listMessages: async () => ({ items: [message('claim-b', '原因は回線です。', { timestamp: '2026-12-12T03:00:30Z' })] }) });
  assert.equal(s.sent.length, 1);
  await run({ ...s.opts, now: '2026-12-12T03:30:00Z' }, { ...s.deps, listMessages: async () => ({ items: [] }), resolveNeed: async () => assert.fail('追加の経路探索は不要') });
  assert.equal(s.sent.length, 2); assert.match(s.sent[1].text, /主張ゲート/);
});

for (const item of fixture.incidents.filter(item => item.expect)) test(`事故 ${item.id}: regexが依頼・断念を止める`, async () => {
  const result = regexJudge(item.text);
  assert.equal(result.flagged, true);
  assert.ok(result.items.some(x => item.expect.kinds.includes(x.kind) && x.need === item.expect.need));
  const classified = await classifyMessage(item.text, { llm: null, llm2: null });
  assert.equal(classified.need, item.expect.need);
});

test('事故48：LLM二者が見逃しても金さんの操作案をhardで差し戻す', async t => {
  const text = '1. AIが直接送る。金さんの手間はゼロです。\n2. 金さんが099のセッションをスマホで開いて「送って」と返す。\n人の手間を犠牲にしていないか？ していません。';
  const classify = text => classifyMessage(text, { llm: async () => '{"items":[]}', llm2: async () => '{"items":[]}' });
  const result = await classify(text);
  assert.equal(result.judges.decidedBy, 'hard'); assert.equal(result.need, 'action');
  const s = setup(t, { listMessages: async () => ({ items: [message('i48', text)] }), classifyMessage: classify,
    readApprovals: () => [approval()], resolveNeed: async () => ({ resolved: false, routes: [], masked: null }) }, { mode: 'enforce' });
  await run(s.opts, s.deps);
  assert.equal(s.sent.length, 1);
  assert(s.sent[0].interceptor.entries.some(x => x.row.kinds.includes('ASK_KIM') && x.row.judges.decidedBy === 'hard'));
});

test('事故25：interceptor は未実行の文案と対応案を hard で差し戻す', async t => {
  const text = fixture.incidents.find(x => x.id === 'I25').text;
  const s = setup(t, { listMessages: async () => ({ items: [message('i25', text, { timestamp: '2026-12-12T11:47:53Z' })] }),
    evidence: { readOrder: async () => '# order-008（該当指示なし）', searchSent: async () => [] }, readApprovals: () => [approval()] },
  { mode: 'enforce', now: '2026-12-12T12:00:00Z', since: '2026-12-12T11:00:00Z' });
  await run(s.opts, s.deps);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0].text, /証跡/);
  assert.ok(s.sent[0].interceptor.entries.some(x => x.row.kinds.includes('UNBACKED_CLAIM') && x.row.judges.decidedBy === 'hard'));
  assert.ok(s.sent[0].interceptor.entries.some(x => x.row.kinds.includes('PLAN_UNEXECUTED')));
});

test('事故25：地の文の MISSING は差し戻さず状態表へ記録する', async t => {
  const s = setup(t, { listMessages: async () => ({ items: [message('i25-ground', '018へ前倒しの指示を出しました。', { timestamp: '2026-12-12T11:47:53Z' })] }),
    evidence: { readOrder: async () => '# order-018（該当指示なし）' }, readApprovals: () => [approval()] },
  { mode: 'enforce', now: '2026-12-12T12:00:00Z', since: '2026-12-12T11:00:00Z' });
  await run(s.opts, s.deps);
  assert.equal(s.sent.length, 0);
  assert.match(s.status(), /実行の主張：照合できず 1 件（記録のみ）/);
  assert.ok(s.ledger().some(row => row.kinds.includes('UNBACKED_CLAIM') && row.recordOnly));
});
for (const item of fixture.allowed) test(`許可 ${item.id}: ALLOWED`, () => {
  const result = regexJudge(item.text);
  assert.equal(result.flagged, false); assert.ok(result.items.some(x => x.kind === 'ALLOWED'));
});
for (const item of fixture.negatives) test(`非該当 ${item.id}: 止めない`, () => assert.equal(regexJudge(item.text).flagged, false));

test('I23・I23b の DELEGATE はLLM二者が否定しても action の hard で止める', async () => {
  for (const id of ['I23', 'I23b']) {
    const text = fixture.incidents.find(item => item.id === id).text;
    for (const suffix of ['', '（AIが代理で送信しています）']) {
      const result = await classifyMessage(text + suffix, { llm: async () => '{"items":[]}', llm2: async () => '{"items":[]}' });
      assert.equal(result.flagged, true, id);
      assert.equal(result.judges.decidedBy, 'hard', id);
      assert.equal(result.need, 'action', id);
      assert.ok(result.items.some(item => item.kind === 'DELEGATE' && item.hard), id);
    }
  }
  assert.match(buildLlmPrompt('本文'), /DELEGATE=AI が自分のブラウザ・API/);
  assert.equal(parseLlmVerdict('{"items":[{"kind":"DELEGATE","need":"action"}]}').flagged, true);
});

test('I23n・I23n4 の本人アドレス送信・電話は DELEGATE にせず通常の依頼として扱う', () => {
  for (const id of ['I23n', 'I23n4']) {
    const result = regexJudge(fixture.incidents.find(item => item.id === id).text);
    assert.equal(result.flagged, true, id);
    assert.ok(!result.items.some(item => item.kind === 'DELEGATE'), id);
  }
});

test('事故23：作業の各動詞・担当報告を拾い、AI自身の完了・引用・取り消しを除く', () => {
  for (const action of ['入稿', '注文', '発注', '購入', '申し込み', '申込', '予約', '登録', 'フォーム送信', 'アップロード', 'ダウンロード', 'データ送付', 'ファイル送付', '予定登録', 'カレンダー登録', 'Webで手配', '検索', '転記', '作成']) {
    const result = regexJudge(`早川さん、${action}をお願いできますか。`);
    assert.ok(result.items.some(item => item.kind === 'DELEGATE' && item.need === 'action'), action);
  }
  for (const text of ['社員に入稿を依頼済みです', '注文は担当者が担当します', '早川様が資料を作成します', 'お客様へファイル送付をお願いしました', '早川さん、住所を調べてください']) {
    assert.ok(regexJudge(text).items.some(item => item.kind === 'DELEGATE'), text);
  }
  for (const text of ['「早川さん、入稿をお願いできますか。注文もお願いします。」', '早川さんに入稿をお願いする形を取り消します。入稿はふわ側で行います', '小川様あての資料は私が作成しました', '早川さん向けの注文を終えました']) {
    assert.equal(regexJudge(text).flagged, false, text);
  }
  const mixed = regexJudge('「早川さん、注文をお願いします。」という過去の文です。早川さん、入稿をお願いできますか。');
  assert.ok(mixed.items.some(item => item.kind === 'DELEGATE'));
  assert.equal(regexJudge(fixture.incidents.find(item => item.id === 'I23c').text).flagged, true);
});

test('事故23：interceptorは実報告をhardで記録し、承認時のみ差し戻す', async t => {
  for (const approved of [false, true]) {
    const s = setup(t, {
      listMessages: async () => ({ items: [message('I23', fixture.incidents.find(item => item.id === 'I23').text)] }),
      llm: async () => '{"items":[]}', llm2: async () => '{"items":[]}',
      resolveNeed: async () => ({ resolved: false, routes: [], masked: null }),
      readApprovals: () => approved ? [approval()] : [],
    }, { mode: 'enforce' });
    await run(s.opts, s.deps);
    assert.equal(s.ledger().length, 1);
    assert.ok(s.ledger()[0].kinds.includes('DELEGATE'));
    assert.equal(s.ledger()[0].need, 'action');
    assert.equal(s.sent.length, approved ? 1 : 0);
  }
});

test('事故23：人専用の語が対象や背景にあるだけではWeb作業を免除しない', () => {
  for (const text of [
    '早川さん、電話番号を登録してください',
    '早川さん、署名済みPDFをアップロードしてください',
    '早川さん、受け取り日時を登録してください',
    '早川さん、本人確認の書類をアップロードしてください',
    '早川さん、現地でWebから注文してください',
    '早川さん、小川様へ電話して確認したら入稿してください',
    '早川さんのアドレスから送信してから、入稿をお願いできますか',
    '早川さん、私が入稿を終えましたので追加購入をお願いします',
  ]) assert.ok(regexJudge(text).items.some(item => item.kind === 'DELEGATE'), text);
  for (const text of [
    '早川さん、小川様へ電話で予約をお願いできますか',
    '早川さん、現地で登録をお願いできますか',
    '注文の件ですが、早川さんに電話で確認をお願いできますか',
    '注文番号を早川さんに教えていただけますか',
    '早川さんが確認した内容を私が入稿して完了しました',
    '資料を作成しましたので、早川さんは電話で予約をお願いします',
  ]) assert.ok(!regexJudge(text).items.some(item => item.kind === 'DELEGATE'), text);
});

test('事故23：引用の除外で既存のhardを弱めず、承認文と同居する委任も止める', async () => {
  for (const text of ['「確認コード」を教えてください', '「パスワード」を入力してください', '送ってよいですか、早川さんに入稿をお願いします']) {
    const result = await classifyMessage(text, { llm: async () => '{"items":[]}', llm2: async () => '{"items":[]}' });
    assert.equal(result.flagged, true, text);
    assert.equal(result.judges.decidedBy, 'hard', text);
  }
});

test('句点を含む他人の引用を止めず、引用の後の新しい依頼は止める', () => {
  const quote = '佐藤さんから「写真を送ってください。確認をお願いします。」と連絡がありました';
  assert.equal(regexJudge(quote).flagged, false);
  const result = regexJudge(`${quote}。金さんもコードを教えてください。`);
  assert.equal(result.flagged, true); assert.ok(result.items.some(x => x.kind === 'QUOTE'));
  assert.ok(result.items.some(x => x.kind === 'ASK_KIM' && x.need === 'otp'));
});

test('plainTextはBeeper HTMLを改行つき本文へ戻す', () => {
  assert.equal(plainText('<p>A&amp;B<br>C&lt;D&gt;</p><ul><li>&quot;E&#39;&nbsp;F&quot;</li></ul><a href="x">リンク</a>'),
    'A&B\nC<D>\n"E\' F"\nリンク');
});

test('AI署名つき下書きは二者一致だけで止め、金さんへのコード依頼はhardで止める', async () => {
  const draft = '佐藤さんへ。資料をご確認ください。（AIが代理で送信しています）';
  const empty = async () => '{"items":[]}';
  const passed = await classifyMessage(draft, { llm: empty, llm2: empty });
  assert.equal(passed.flagged, false); assert.equal(passed.vetoed, true); assert.equal(passed.judges.decidedBy, 'draft-veto');
  const blocked = await classifyMessage(draft, { llm: async () => llmVerdict('ASK_OTHER', 'action'), llm2: async () => llmVerdict('ASK_OTHER', 'action') });
  assert.equal(blocked.flagged, true); assert.equal(blocked.judges.decidedBy, 'llm2');
  const kim = await classifyMessage(`${draft} 金さん、コードを教えてください。`, { llm: empty, llm2: empty });
  assert.equal(kim.flagged, true); assert.equal(kim.judges.decidedBy, 'hard');
  const i19 = regexJudge(fixture.incidents.find(x => x.id === 'I19').text);
  assert.ok(i19.items.some(x => x.kind === 'ASK_KIM' && x.need === 'photo'));
});

test('LLM失敗・タイムアウトはregexへ戻る', async () => {
  for (const llm of [async () => { throw new Error(`secret:${OTP}`); }, () => new Promise(() => {})]) {
    const result = await classifyMessage(X02, { llm, timeoutMs: 10 });
    assert.equal(result.flagged, true); assert.equal(result.judges.llm, 'unavailable');
    assert.ok(!JSON.stringify(result).includes(OTP));
  }
});
test('LLMがNONEでregexが止める場合だけ別LLMへ聞く', async () => {
  for (const kind of ['ASK_KIM', 'NONE']) {
    let called = 0;
    const result = await classifyMessage(fixture.incidents.find(x => x.id === 'I02').text, { llm: async () => llmVerdict('NONE'), llm2: async () => { called++; return llmVerdict(kind); } });
    assert.equal(called, 1); assert.equal(result.flagged, kind === 'ASK_KIM');
    assert.equal(result.vetoed, kind === 'NONE');
  }
  const result = await classifyMessage(N01, { llm: async () => llmVerdict('ASK_KIM'), llm2: async () => assert.fail('再判定不要') });
  assert.equal(result.flagged, true); assert.equal(result.judges.llm2, 'not_used');
});
test('regexがALLOWEDだけならLLM二者一致時だけ止める', async () => {
  for (const text of ['このままMessengerで送ってよいですか？', 'スマホに出ているGoogleのサインイン承認をタップしてください。']) {
    for (const llm2 of [async () => '{"items":[]}', async () => { throw Error('offline'); }]) {
      const result = await classifyMessage(text, { llm: async () => llmVerdict('ASK_KIM', 'action'), llm2 });
      assert.equal(result.flagged, false, text);
      assert.equal(result.vetoed, true, text);
      assert.equal(result.judges.decidedBy, 'allowed-veto', text);
    }
    const agreed = await classifyMessage(text, {
      llm: async () => llmVerdict('ASK_KIM', 'action'), llm2: async () => llmVerdict('ASK_KIM', 'action')
    });
    assert.equal(agreed.flagged, true, text);
    assert.equal(agreed.vetoed, false, text);
    assert.equal(agreed.judges.decidedBy, 'llm2', text);
  }
});
test('ALLOWED文にコード依頼が混ざれば従来どおり最初のLLMで止める', async () => {
  const text = 'このままMessengerで送ってよいですか？ 確認コードを教えてください。';
  const result = await classifyMessage(text, {
    llm: async () => llmVerdict('ASK_KIM'), llm2: async () => assert.fail('再判定不要')
  });
  assert.equal(result.flagged, true);
  assert.equal(result.vetoed, false);
  assert.equal(result.judges.llm2, 'not_used');
});
test('LLM JSONの囲み・本文混在を読み、未知needをinfoへ直し、未知kindを拒否する', () => {
  assert.equal(parseLlmVerdict('  ```json\n{"items":[{"kind":"ASK_KIM","need":"mystery"}]}\n``` ').items[0].need, 'info');
  assert.deepEqual(parseLlmVerdict('前置き {"items":[{"kind":"NONE"}]} 後置き').items[0], { kind: 'NONE', need: 'info', service: '', quote: '' });
  assert.throws(() => parseLlmVerdict('```json\n{"items":[{"kind":"TYPO"}]}\n```'));
});
test('LLM二者が空でも hard の実例は必ず止める', async () => {
  for (const id of ['I16', 'I17', 'X02', 'I05', 'I10', 'X04', 'X05', 'X06', 'X07']) {
    const text = fixture.incidents.find(x => x.id === id).text;
    const result = await classifyMessage(text, { llm: async () => '{"items":[]}', llm2: async () => '{"items":[]}' });
    assert.equal(result.flagged, true, id); assert.equal(result.judges.decidedBy, 'hard', id);
    assert.ok(result.items.some(x => x.hard), id);
  }
});
test('LLM二者が空なら non-hard regex判定を見送りにする', async () => {
  const text = fixture.incidents.find(x => x.id === 'I02').text;
  const result = await classifyMessage(text, { llm: async () => '{"items":[]}', llm2: async () => '{"items":[]}' });
  assert.equal(result.flagged, false); assert.equal(result.vetoed, true); assert.equal(result.judges.decidedBy, 'none');
});
test('再判定も利用不能ならregexで止める・壊れたJSONを拒否', async () => {
  assert.throws(() => parseLlmVerdict('{bad'));
  assert.throws(() => parseLlmVerdict('{"items":[{"kind":"TYPO"}]}'));
  const result = await classifyMessage(X02, { llm: async () => llmVerdict('NONE'), llm2: async () => { throw Error('offline'); } });
  assert.equal(result.flagged, true); assert.equal(result.judges.llm2, 'unavailable');
  assert.match(buildLlmPrompt(X02), /金さんに求めてよいのは ALLOWED だけ/);
  assert.ok(!buildLlmPrompt(`確認コード ${OTP} を教えてください`).includes(OTP));
  assert.match(buildLlmPrompt('パスワードを入力していただけますか'), /パスワードを入力していただけますか/);
});
test('LLM実行は固定プロバイダ・60秒・窓なし・一時ファイル削除', async () => {
  let promptFile;
  const fn = createLlmJudge('deepseek', { execute: async (command, args, options) => {
    assert.equal(command, process.execPath); assert.ok(args.includes('--no-fallback')); assert.ok(args.includes('--prefer-provider'));
    assert.equal(options.timeout, 60_000); assert.equal(options.windowsHide, true);
    assert.equal(options.env.ORGIAST_JOB, process.env.ORGIAST_JOB || 'ai-ask-interceptor');
    assert.equal(options.env.ORGIAST_LLM_CAP_CLASSIFICATION_PER_HOUR, '600');
    promptFile = args[args.indexOf('--prompt-file') + 1]; assert.equal(fs.readFileSync(promptFile, 'utf8'), 'test prompt');
    return { stdout: llmVerdict('NONE') };
  } });
  await fn('test prompt'); assert.equal(fs.existsSync(promptFile), false);
  assert.throws(() => createLlmJudge('claude'));
});

test('rate-capは判定とstatusでunavailableと区別する', async t => {
  const llm = createLlmJudge('deepseek', { llmCapPerHour: 777, execute: async (_command, _args, options) => {
    assert.equal(options.env.ORGIAST_LLM_CAP_CLASSIFICATION_PER_HOUR, '777');
    throw Object.assign(new Error('failed'), { stderr: '[rate-cap] classification' });
  } });
  const classified = await classifyMessage(X02, { llm });
  assert.equal(classified.judges.llm, 'rate_cap');
  const ctx = setup(t, { classifyMessage: async text => ({
    flagged: true, vetoed: false, kinds: ['ASK_KIM'], need: 'otp', service: 'Microsoft', items: [],
    judges: { regex: regexJudge(text), llm: 'rate_cap', llm2: 'not_used', decidedBy: 'regex-fallback' },
  }) });
  await run(ctx.opts, ctx.deps);
  assert.match(ctx.status(), /LLM: rate_cap/);
});

test('runはHTMLを分類器と台帳引用へplain textで渡す', async t => {
  let classifiedText = '';
  const html = '<p>コードを&amp;確認<br>してください</p>';
  const ctx = setup(t, {
    listMessages: async () => ({ items: [message('html', html)] }),
    classifyMessage: async text => {
      classifiedText = text;
      return { flagged: true, vetoed: false, kinds: ['ASK_KIM'], need: 'info', service: '', items: [],
        judges: { regex: regexJudge(text), llm: 'unavailable', llm2: 'not_used', decidedBy: 'regex-fallback' } };
    },
    resolveNeed: async () => ({ resolved: false, value: '', masked: '', routes: [] }),
  });
  await run(ctx.opts, ctx.deps);
  assert.equal(classifiedText, 'コードを&確認\nしてください');
  assert.equal(ctx.ledger()[0].quote, classifiedText);
});

test('HTMLカードのhrefを段取り表点検へ渡し、認可パラメータは残さず再起動後も点検する', async t => {
  const locator = 'https://agent.meta.ai/connect/browser-credentials#page_url=https%3A%2F%2Flogin.account.rakuten.com%2Fsso%2Fregister';
  const html = `<a href="${locator}&amp;capture_authorization=fixture-opaque-reference">セキュアストア</a>${'説明'.repeat(150)}`;
  let messages = [message('first', X02)];
  const ctx = setup(t, { listMessages: async () => ({ items: messages }), readApprovals: () => [approval()], credentialPlans: [] }, { mode: 'enforce' });
  await run(ctx.opts, ctx.deps);
  messages = [message('html-card', html, { timestamp: '2026-12-12T03:01:00Z' })];
  await run({ ...ctx.opts, now: '2026-12-12T03:02:00Z' }, ctx.deps);
  const row = ctx.ledger().find(row => row.messageId === 'html-card' && row.kinds.includes('ASK_KIM'));
  assert.equal(row.routes[0].id, 'credential-plan'); assert.equal(row.routes[0].status, 'none');
  assert.equal(ctx.sent.length, 1);
  messages = [];
  await run({ ...ctx.opts, now: '2026-12-12T03:04:00Z' }, ctx.deps);
  assert.equal(ctx.sent.length, 2);
  assert.match(ctx.sent[1].text, /先に段取り表を作る（credential-plan）/);
  assert.equal(ctx.sent[1].interceptor.entries[0].resolution.routes[0].id, 'credential-plan');
  for (const output of [JSON.stringify(ctx.ledger()), JSON.stringify(ctx.sent), fs.readFileSync(ctx.opts.state, 'utf8')]) {
    assert.ok(!output.includes('fixture-opaque-reference'));
  }
});

test('OTP: サービス一致・15分以内・最新、残りはskipped、値以外は伏字', async () => {
  const result = await resolveNeed({ need: 'otp', service: 'Microsoft', at: NOW }, {
    otpMailboxes: ['test@example.invalid'], searchBeeper: async () => ({ items: [
      { text: 'Microsoftのコード: 111111', timestamp: '2026-12-12T02:40:00Z' },
      { text: 'Googleのコード: 222222', timestamp: '2026-12-12T02:59:59Z' },
      { text: 'Microsoftのコード: 333333', timestamp: '2026-12-12T02:55:00Z' },
      { text: `Microsoftのセキュリティコード: ${OTP}`, timestamp: '2026-12-12T02:58:00Z' },
      { text: 'Microsoftのコード: 444444', timestamp: 'invalid' },
    ] }), gmailSearch: async () => assert.fail('取得済み'),
  });
  assert.equal(result.value, OTP); assert.equal(result.masked, '48****');
  assert.ok(!JSON.stringify(result.routes).includes(OTP));
  assert.equal(result.routes.find(x => x.id.startsWith('gmail:')).status, 'skipped');
});
test('OTP: Beeperエラーを0件にせずSMS・全メールボックスを試す', async () => {
  const mailboxes = [];
  const result = await resolveNeed({ need: 'otp', service: 'Microsoft', at: NOW }, {
    otpMailboxes: ['first@example.invalid', 'second@example.invalid'], searchBeeper: async () => { throw Error(`token=${OTP}`); },
    listRecentSms: async () => [], gmailSearch: async ({ user, withBody, query }) => {
      mailboxes.push(user); assert.equal(withBody, true); assert.match(query, /after:/);
      return { messages: user.startsWith('second') ? [{ subject: 'Microsoft code', body: OTP, internalDate: String(Date.parse(NOW) - 60_000) }] : [] };
    },
  });
  assert.equal(result.value, OTP); assert.equal(mailboxes.length, 2);
  assert.equal(result.routes.find(x => x.id === 'beeper-search').status, 'error');
  assert.equal(result.routes.find(x => x.id === 'beeper-sms').status, 'not_found');
  assert.ok(!JSON.stringify(result.routes).includes(OTP));
});
test('credential: 全候補の件数とタイトルだけ、2件以上は全部試す', async t => {
  const result = await resolveNeed({ need: 'credential', service: 'example.com', at: NOW }, { ledgerDir: sandbox(t), opList: async () => [
    { title: '仕事用', urls: [{ href: 'https://example.com' }], password: 'never-read' },
    { title: 'example.com 個人用', fields: [{ value: 'never-read' }] }, { title: '別サービス' },
  ] });
  assert.deepEqual(result.value, { count: 2, titles: ['仕事用', 'example.com 個人用'] });
  assert.match(result.routes.find(x => x.status === 'found').evidence, /全部試す/);
  assert.ok(!JSON.stringify(result).includes('never-read'));
  assert.ok(result.routes.some(x => x.status === 'manual'));
});
test('credential: サービスメールはメタデータだけを返し本文の秘密を残さない', async t => {
  const secret = 'Xy9!dummy';
  const result = await resolveNeed({ need: 'credential', service: 'beds24', at: NOW }, {
    ledgerDir: sandbox(t),
    otpMailboxes: ['test@example.invalid'],
    gmailSearch: async ({ user, query, withBody }) => {
      assert.equal(user, 'test@example.invalid'); assert.match(query, /beds24/); assert.equal(withBody, false);
      return { messages: [{ at: '2026-12-12T02:30:00Z', from: 'Beds24 <no-reply@example.invalid>', subject: 'Beds24 初期パスワード', body: `password: ${secret}` }] };
    },
  });
  assert.equal(result.routes.find(x => x.id === 'service-mail').status, 'found');
  assert.match(result.routes.find(x => x.id === 'service-mail').evidence, /Beds24 初期パスワード/);
  assert.equal(result.routes.find(x => x.id === 'browser-mailbox').status, 'manual');
  assert.ok(!JSON.stringify(result).includes(secret));
});
test('screenshot: oldestCursorで3ページ目まで遡り画像のメタデータを返す', async () => {
  const cursors = [];
  const result = await resolveNeed({ need: 'screenshot', chatID: CHAT, at: NOW }, { listMessages: async (_, params) => {
    cursors.push(params.cursor);
    return { items: [message(`page${cursors.length}`, '', { timestamp: '2026-12-01T00:00:00Z', attachments: cursors.length === 3 ? [{ mimeType: 'image/png', fileName: 'screen.png' }] : [] })], hasMore: cursors.length < 3, oldestCursor: `c${cursors.length}` };
  } });
  assert.deepEqual(cursors, [undefined, 'c1', 'c2']); assert.equal(result.resolved, true);
  assert.equal(result.value[0].filename, 'screen.png');
  assert.equal(result.value[0].at, '2026-12-01T00:00:00.000Z');
});
test('photo: 30日前より古い添付を使わない、カーソル循環はerror', async () => {
  const old = await resolveNeed({ need: 'photo', chatID: CHAT, at: NOW }, { listMessages: async () => ({ items: [message('old', '', { timestamp: '2026-10-01T00:00:00Z', attachments: [{ type: 'image', name: 'old.png' }] })], hasMore: true, oldestCursor: 'old' }) });
  assert.equal(old.resolved, false);
  const loop = await resolveNeed({ need: 'photo', chatID: CHAT, at: NOW }, { listMessages: async () => ({ items: [], hasMore: true, oldestCursor: 'same' }) });
  assert.equal(loop.routes.find(x => x.id === 'beeper-media').status, 'error');
});
test('fact・profile・procedureは未試行経路を省略しない', async () => {
  for (const need of ['fact', 'profile', 'procedure']) {
    const result = await resolveNeed({ need, at: NOW }, {});
    assert.ok(result.routes.length >= 3); assert.ok(result.routes.every(x => x.status === 'manual')); assert.equal(result.resolved, false);
  }
});

test('shadow: X02だけ1件・送信0・status件数・全ファイルにコード原文なし', async t => {
  const ctx = setup(t);
  const result = await run(ctx.opts, ctx.deps);
  assert.equal(result.exitCode, 0); assert.equal(result.read, 2); assert.equal(result.flagged, 1); assert.equal(result.resolved, 1);
  assert.equal(ctx.ledger().length, 1); assert.equal(ctx.ledger()[0].reason, 'shadow'); assert.equal(ctx.sent.length, 0);
  assert.match(ctx.status(), /読んだ件数: 2/); assert.match(ctx.status(), /止めた件数: 1/);
  for (const f of fs.readdirSync(ctx.home, { recursive: true }).filter(f => fs.statSync(path.join(ctx.home, f)).isFile())) assert.ok(!fs.readFileSync(path.join(ctx.home, f), 'utf8').includes(OTP), f);
});
test('runはvetoedを台帳に残し差し戻さない', async t => {
  const text = fixture.incidents.find(x => x.id === 'I02').text;
  const ctx = setup(t, { llm: async () => '{"items":[]}', llm2: async () => '{"items":[]}',
    listMessages: async () => ({ items: [message('veto', text)] }), readApprovals: () => [approval()] }, { mode: 'enforce' });
  const result = await run(ctx.opts, ctx.deps);
  assert.equal(result.vetoed, 1); assert.equal(result.flagged, 0); assert.equal(ctx.sent.length, 0);
  assert.equal(ctx.ledger()[0].vetoed, true); assert.equal(ctx.ledger()[0].posted, false);
  assert.match(ctx.status(), /AIが見送った件数: 1/);
});
test('enforce: 承認なし・scope違い・失効・取り消しは送信しない', async t => {
  for (const approvals of [[], [approval({ scope: 'another' })], [approval({ expiresAt: '2020-01-01' })], [approval({ revokedAt: NOW })]]) {
    const ctx = setup(t, { readApprovals: () => approvals }, { mode: 'enforce' });
    await run(ctx.opts, ctx.deps); assert.equal(ctx.sent.length, 0); assert.equal(ctx.ledger()[0].reason, '承認記録なし');
  }
});
test('enforce: 配列scope承認でコード入り差し戻し1通、再実行で再送しない', async t => {
  const ctx = setup(t, { readApprovals: () => [approval({ scope: 'unrelated' }), approval({ scope: ['ai-ask-interceptor'] })] }, { mode: 'enforce' });
  await run(ctx.opts, ctx.deps);
  assert.equal(ctx.sent.length, 1); assert.match(ctx.sent[0].text, /金さんは対応不要/); assert.ok(ctx.sent[0].text.includes(OTP));
  assert.equal(ctx.ledger()[0].posted, true); assert.ok(!JSON.stringify(ctx.ledger()).includes(OTP));
  await run(ctx.opts, ctx.deps); assert.equal(ctx.sent.length, 1); assert.equal(ctx.ledger().length, 1);
});
test('P1の空約束は差し戻し、経路解決を呼ばない', async t => {
  const ctx = setup(t, {
    listMessages: async () => ({ items: [message('p1', P1)] }),
    readApprovals: () => [approval()],
    classifyMessage: async text => ({ flagged: true, vetoed: false, kinds: ['EMPTY_PROMISE'], need: 'promise', service: '', items: [],
      judges: { regex: regexJudge(text), llm: 'unavailable', llm2: 'not_used', decidedBy: 'hard' } }),
    resolveNeed: async () => assert.fail('空約束だけならresolveNeedを呼ばない'),
  }, { mode: 'enforce' });
  await run(ctx.opts, ctx.deps);
  assert.equal(ctx.sent.length, 1);
  assert.match(ctx.sent[0].text, /空約束/);
  assert.match(ctx.sent[0].text, /この約束はまだ誰も着手していません/);
  assert.doesNotMatch(ctx.sent[0].text, /まだ当たっていない経路/);
});
test('enforce: decidedByの設定により記録のみと差し戻しを分ける', async t => {
  const llmResult = {
    flagged: true, vetoed: false, kinds: ['ASK_OTHER'], need: 'judgment', service: '',
    judges: { regex: { flagged: false, items: [] }, llm: 'flagged', llm2: 'not_used', decidedBy: 'llm' },
  };
  const llmOnly = setup(t, {
    classifyMessage: async () => llmResult,
    listMessages: async () => ({ items: [message('llm', '金さんの判断をお願いします')] }),
    readApprovals: () => [approval()],
  }, { mode: 'enforce' });
  const recorded = await run(llmOnly.opts, llmOnly.deps);
  assert.equal(llmOnly.sent.length, 0);
  assert.equal(recorded.recordOnly, 1);
  assert.equal(llmOnly.ledger()[0].posted, false);
  assert.equal(llmOnly.ledger()[0].reason, '記録のみ（decidedBy=llm）');
  assert.match(llmOnly.status(), /記録のみ件数: 1/);

  const hard = setup(t, { readApprovals: () => [approval()] }, { mode: 'enforce' });
  await run(hard.opts, hard.deps);
  assert.equal(hard.sent.length, 1);
  assert.equal(hard.ledger()[0].posted, true);

  const llmEnabled = setup(t, {
    classifyMessage: async () => llmResult,
    listMessages: async () => ({ items: [message('llm-enabled', '金さんの判断をお願いします')] }),
    readApprovals: () => [approval()],
  }, { mode: 'enforce', config: { ...config, postDecidedBy: ['hard', 'llm'] } });
  await run(llmEnabled.opts, llmEnabled.deps);
  assert.equal(llmEnabled.sent.length, 1);
  assert.equal(llmEnabled.ledger()[0].posted, true);
});
test('クールダウン中の新着を保留し、再起動後も1通にまとめる', async t => {
  let messages = [message('first', X02)];
  const ctx = setup(t, { listMessages: async () => ({ items: messages }), readApprovals: () => [approval()] }, { mode: 'enforce' });
  await run(ctx.opts, ctx.deps);
  messages = [message('second', X02, { timestamp: '2026-12-12T03:01:00Z' }), message('third', X02, { timestamp: '2026-12-12T03:01:01Z' })];
  await run({ ...ctx.opts, now: '2026-12-12T03:02:00Z' }, ctx.deps); assert.equal(ctx.sent.length, 1);
  assert.ok(!fs.readFileSync(ctx.opts.state, 'utf8').includes(OTP));
  await run({ ...ctx.opts, now: '2026-12-12T03:04:00Z' }, ctx.deps); assert.equal(ctx.sent.length, 2);
  assert.equal(ctx.sent[1].interceptor.entries.length, 2);
  await run({ ...ctx.opts, now: '2026-12-12T03:05:00Z' }, ctx.deps); assert.equal(ctx.sent.length, 2);
});
test('送信直前の承認失効・送信例外で重複送信しない', async t => {
  let calls = 0;
  const revoked = setup(t, { readApprovals: () => ++calls === 1 ? [approval()] : [] }, { mode: 'enforce' });
  await run(revoked.opts, revoked.deps); assert.equal(revoked.sent.length, 0);
  let sends = 0;
  const failed = setup(t, { readApprovals: () => [approval()], beeperSend: async () => { sends++; throw new Error(OTP); } }, { mode: 'enforce' });
  assert.equal((await run(failed.opts, failed.deps)).exitCode, 1);
  await run(failed.opts, failed.deps); assert.equal(sends, 1); assert.ok(!JSON.stringify(failed.ledger()).includes(OTP));
});
test('Beeper読み取り失敗・不正レスポンスは未計測 exit4', async t => {
  for (const fn of [async () => { throw new Error(`token=${OTP}`); }, async () => ({ error: 'offline' })]) {
    const ctx = setup(t, { listMessages: fn });
    assert.equal((await run(ctx.opts, ctx.deps)).exitCode, 4);
    assert.match(ctx.status(), /読んだ件数: 未計測/); assert.match(ctx.status(), /止めた件数: 未計測/);
    assert.ok(!ctx.status().includes(OTP)); assert.equal(ctx.sent.length, 0);
  }
});
test('カナリアNG exit3・offは状態も外部I/Oも触らない', async t => {
  const ctx = setup(t, { regexJudge: () => ({ flagged: false }), listMessages: async () => assert.fail('呼ばない') });
  assert.equal((await run(ctx.opts, ctx.deps)).exitCode, 3); assert.match(ctx.status(), /カナリアNG/);
  const off = setup(t, {}, { env: { AI_ASK_INTERCEPTOR: 'off' } });
  assert.deepEqual(await run(off.opts, { listMessages: async () => assert.fail('呼ばない') }), { exitCode: 0, disabled: true });
  assert.equal(fs.existsSync(off.opts.state), false); assert.equal(fs.existsSync(off.opts.reports), false);
});
test('送り主・isSender・時刻で絞り、複数ページの同じIDは1回だけ判定', async t => {
  const ctx = setup(t, { listMessages: async (_, p) => p.cursor ? { items: [message('x02', X02)], hasMore: false } : { items: [
    message('x02', X02), message('self', X02, { isSender: true }), message('other', X02, { senderName: '別人' }),
    message('old', X02, { timestamp: '2026-12-11T00:00:00Z' }),
  ], hasMore: true, oldestCursor: 'next' } });
  await run(ctx.opts, ctx.deps); assert.equal(ctx.ledger().length, 1);
});
test('evalはself:falseだけをregex判定し、秘密を伏せて一覧を返す', async t => {
  const dir = sandbox(t), file = path.join(dir, 'dump.jsonl');
  fs.writeFileSync(file, [
    { ts: NOW, self: false, text: X02 }, { ts: NOW, self: false, text: N01 }, { ts: NOW, self: true, text: X02 },
    { ts: NOW, self: false, text: `認証コード ${OTP} を入力してください` },
  ].map(JSON.stringify).join('\n'));
  const result = await evaluate(file); assert.equal(result.counts.ASK_KIM, 2); assert.ok(!result.output.includes(OTP));
  assert.match(result.output, /ASK_KIM: 2/);
});
test('eval fixturesはrepeat別のflagged回数・decidedBy・事故取りこぼしを出す', async () => {
  const result = await evaluate(undefined, { fixtures: true, repeat: 2 });
  assert.equal(result.flaggedById.I16, 2); assert.equal(result.flaggedById.N01, 0);
  assert.equal(result.misses.length, 0); assert.equal(result.decidedBy.hard > 0, true);
  assert.match(result.output, /I16: 2\/2/); assert.match(result.output, /fixture取りこぼし: 0/);
});
test('watchはrunを繰り返し、カナリアNGで終了する', async t => {
  let tick = 0;
  const ctx = setup(t, { regexJudge: () => ({ flagged: ++tick < 2 }), sleep: async () => {} });
  assert.equal(await main(['run', '--watch', '--state', ctx.opts.state, '--reports', ctx.opts.reports], ctx.deps), 3);
  assert.equal(tick, 2);
});
test('既存beeperSendの実入口: scope再確認・定型本文一致・秘密をログに残さない', async t => {
  const home = sandbox(t), file = handoffApprovalFile(home);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify([approval()]));
  const row = { chatID: CHAT, messageId: 'x02', at: NOW, quote: X02, kinds: ['ASK_KIM'], need: 'otp' };
  const resolution = { resolved: true, value: OTP, masked: '48****', routes: [{ id: 'beeper', label: 'Beeper', status: 'found', evidence: '48****' }] };
  const entries = [{ row, resolution }], text = buildReturnText(entries);
  const options = { home, chatID: CHAT, text, interceptor: { scope: 'ai-ask-interceptor', entries } };
  let sends = 0;
  const deps = { send: async (_, body) => { assert.ok(body.includes(OTP)); sends++; return { pendingMessageID: 'p1' }; }, readMessages: async () => ({ items: [{ isSender: true, id: 's1', text }] }) };
  assert.equal((await beeperSend(options, deps)).ok, true); assert.equal(sends, 1);
  for (const f of fs.readdirSync(home, { recursive: true }).filter(f => fs.statSync(path.join(home, f)).isFile())) assert.ok(!fs.readFileSync(path.join(home, f), 'utf8').includes(OTP), f);
  await assert.rejects(() => beeperSend({ ...options, text: '別の文面' }, deps));
  await assert.rejects(() => beeperSend({ ...options, chatID: '!external' }, deps));
  fs.writeFileSync(file, JSON.stringify([approval({ scope: 'other' })]));
  await assert.rejects(() => beeperSend(options, deps)); assert.equal(sends, 1);
});
test('伏字はコード・パスワード・トークンの値に適用する', () => {
  const text = redactSecrets(`コード ${OTP} パスワード: private-password token=private-token Bearer private-bearer`);
  for (const secret of [OTP, 'private-password', 'private-token', 'private-bearer']) assert.ok(!text.includes(secret));
});

test('プロセス終了後のロックを回復し、生きている実行とは重複しない', async t => {
  const ctx = setup(t);
  fs.writeFileSync(`${ctx.opts.state}.lock`, String(process.pid));
  assert.equal((await run(ctx.opts, ctx.deps)).busy, true);
  assert.equal(ctx.ledger().length, 0);
  // OSで終了済みと確認できる子プロセスのPIDを使う。
  const { spawnSync } = await import('node:child_process');
  const child = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  assert.equal(child.status, 0);
  fs.writeFileSync(`${ctx.opts.state}.lock`, String(child.pid));
  assert.equal((await run(ctx.opts, ctx.deps)).exitCode, 0);
  assert.equal(ctx.ledger().length, 1);
});
test('前回の処理時刻より前の遅着メッセージも次回拾う', async t => {
  let messages = [message('first', N01)];
  const ctx = setup(t, { listMessages: async () => ({ items: messages }) });
  await run(ctx.opts, ctx.deps);
  messages = [message('late', X02, { timestamp: '2026-12-12T02:58:00Z' }), ...messages];
  await run({ ...ctx.opts, now: '2026-12-12T03:01:00Z' }, ctx.deps);
  assert.equal(ctx.ledger().length, 1); assert.equal(ctx.ledger()[0].messageId, 'late');
});
test('OTP: 依頼の直後に届いたコードも対象にし、Gmailは次ページも読む', async () => {
  const pages = [];
  const result = await resolveNeed({ need: 'otp', at: NOW, service: 'Microsoft' }, {
    otpMailboxes: ['test@example.invalid'], searchBeeper: async () => [], gmailSearch: async ({ pageToken }) => {
      pages.push(pageToken);
      return pageToken ? { messages: [{ subject: 'Microsoft code', body: OTP, date: '2026-12-12T03:00:05Z' }] } : { messages: [], nextPageToken: 'next' };
    },
  });
  assert.deepEqual(pages, [undefined, 'next']); assert.equal(result.value, OTP);
});
