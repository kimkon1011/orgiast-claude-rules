import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadRegistry, loadState, resolveStateFile, checkText, checkPlan, buildRejectNotice, buildEscalationOrder, probe, unseal, render } from './lib/route-registry.mjs';
import { run } from './ai-ask-interceptor.mjs';
import { beeperSend } from './beeper-send.mjs';
import { extractIds } from './order-append.mjs';
import { seed20261212 } from './browser-profile-ledger.mjs';
import { checkCoverage } from './lib/incident-coverage.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const registry = loadRegistry(), now = '2026-12-14T22:40:00.000Z', account = 'seisaku-team@orgiast.jp';
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/route-registry/cases.json', import.meta.url), 'utf8'));
const watch = JSON.parse(fs.readFileSync(new URL('../config/ai-ask-interceptor.json', import.meta.url), 'utf8'));
const chatID = watch.chats[0].chatID, incident = fixture.cases[0].text;
const msg = (id = 'incident43', text = incident, extra = {}) => ({ id, text, senderName: 'ふわ', isSender: false, timestamp: now, ...extra });
function sandbox(t) {
  const home = fs.mkdtempSync(path.join(root, '.route-registry-test-'));
  t.after(() => { assert.ok(path.resolve(home).startsWith(path.resolve(root) + path.sep)); fs.rmSync(home, { recursive: true, force: true }); });
  return home;
}
function envFor(home) {
  return { ORGIAST_HOME: home, USERPROFILE: home, HOME: home, TMP: home, TEMP: home,
    HUMAN_ASK_TICKET_DIR: path.join(home, 'reports', 'human-ask-tickets'),
    ROUTE_REGISTRY_STATE: path.join(home, 'reports', 'route-registry', 'state.json'), PREMISE_LOG_DIR: path.join(home, 'premise') };
}
function cli(home, args, script = 'route-registry.mjs') {
  return spawnSync(process.execPath, [path.join(root, 'tools', script), ...args], { encoding: 'utf8', cwd: root, env: { ...process.env, ...envFor(home) } });
}
function setup(t, overrides = {}, options = {}) {
  const home = sandbox(t), sent = [], orders = [];
  const opts = { home, env: envFor(home), reports: path.join(home, 'reports'), state: path.join(home, 'watch-state.json'), now,
    config: { ...watch, chats: [watch.chats[0]], discover: undefined }, mode: 'shadow', hostname: 'route-test',
    ledgerDir: path.join(home, 'ledger'), accountConfig: { mailboxes: [] }, ...options };
  const deps = { listMessages: async () => ({ items: [msg()] }), readPreflightRecords: () => [], readApprovals: () => [],
    classifyMessage: async () => ({ flagged: false, judges: { decidedBy: 'none' } }),
    evidence: { readOrder: async () => '', searchSent: async () => [] },
    appendDriveOrder: async ({ pc, block }) => {
      assert.equal(pc, '014'); assert.equal(extractIds(block).length, 1); orders.push(block);
      return { orderId: extractIds(block)[0], pc };
    },
    beeperSend: async o => { sent.push(o); return { ok: true, messageID: 'sent' }; }, ...overrides };
  const rows = () => fs.readdirSync(path.join(opts.reports, 'human-ask-intercepts')).filter(f => f.endsWith('.jsonl'))
    .flatMap(f => fs.readFileSync(path.join(opts.reports, 'human-ask-intercepts', f), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
  const status = () => fs.readFileSync(path.join(opts.reports, 'human-ask-intercepts', 'status-route-test.md'), 'utf8');
  return { home, opts, deps, sent, orders, rows, status };
}

for (const c of fixture.cases) test(`replay ${c.id}`, () => {
  for (const status of ['migrating', 'sealed']) {
    const r = checkText(c.text, { registry, state: { 'mail-seisaku': { status } } });
    assert.equal(r.decision, c.decision); if (c.kind) { assert.equal(r.kind, c.kind); assert.equal(r.status, status); }
  }
});

test('plan：対象アカウントと操作の組だけを判定する', () => {
  for (const op of ['send', 'draft', 'read']) for (const status of ['migrating', 'sealed']) {
    const options = { registry, state: { 'mail-seisaku': { status } } };
    assert.equal(checkPlan({ account, op, route: 'browser-gmail' }, options).decision, 'STOP');
    assert.equal(checkPlan({ account, op, route: 'gmail-connector' }, options).decision, 'STOP');
    assert.equal(checkPlan({ account, op, route: 'dwd' }, options).decision, 'OK');
    assert.equal(checkPlan({ account: 'other@example.test', op, route: 'browser-gmail' }, options).decision, 'OK');
    assert.equal(checkPlan({ account, op: 'purchase', route: 'browser-gmail' }, options).decision, 'OK');
  }
});

test('状態が無ければ正本を使い、壊れた状態は黙って通さない', t => {
  const home = sandbox(t), file = path.join(home, 'state.json');
  assert.deepEqual(loadState(file), {});
  assert.equal(checkText(incident, { registry, state: loadState(file) }).status, 'migrating');
  assert.equal(resolveStateFile({ env: { ROUTE_REGISTRY_STATE: file }, home }), file);
  assert.equal(resolveStateFile({ env: { HUMAN_ASK_TICKET_DIR: path.join(home, 'reports', 'tickets') }, home }), path.join(home, 'reports', 'route-registry', 'state.json'));
  fs.writeFileSync(file, '{'); assert.throws(() => loadState(file));
  fs.writeFileSync(file, '{"mail-seisaku":{"status":"unknown"}}'); assert.throws(() => loadState(file), /形式不正/);
});

test('probe：3スコープ実測→apply時のみ封鎖、再実行は不変、unsealと写し', async t => {
  const home = sandbox(t), file = envFor(home).ROUTE_REGISTRY_STATE;
  let calls = 0;
  const deps = { probeScopes: async ({ user, scopes }) => {
    calls++; assert.equal(user, account);
    assert.deepEqual(scopes, ['send', 'compose', 'readonly'].map(s => `https://www.googleapis.com/auth/gmail.${s}`));
    return scopes.map(scope => ({ scope, ok: true }));
  } };
  const dry = await probe({ registry, file, deps, now });
  assert.equal(dry.ok, true); assert.deepEqual(dry.state, {}); assert.equal(fs.existsSync(file), false);
  const result = await probe({ registry, file, deps, now, apply: true });
  assert.equal(result.state['mail-seisaku'].status, 'sealed'); assert.equal(result.state['mail-seisaku'].sealedAt, now);
  const md = fs.readFileSync(path.join(path.dirname(file), 'route-registry.md'), 'utf8');
  assert.match(md, /^role: cache/); assert.match(md, /閉鎖済み/); assert.equal(md.trim().split('\n').length, 7);
  const before = fs.readFileSync(file, 'utf8');
  await probe({ registry, file, deps, now: '2026-12-15T03:00:00Z', apply: true });
  assert.equal(calls, 2); assert.equal(fs.readFileSync(file, 'utf8'), before);
  const back = unseal({ id: 'mail-seisaku', registry, file });
  assert.equal(back['mail-seisaku'].status, 'migrating'); assert.equal(back['mail-seisaku'].sealedAt, undefined);
  assert.match(fs.readFileSync(path.join(path.dirname(file), 'route-registry.md'), 'utf8'), /移行中・暫定運用/);
  assert.throws(() => unseal({ id: 'missing', registry, file }));
});

test('probe：ng・欠落・例外は封鎖しない。秘密を状態へ残さない', async t => {
  const home = sandbox(t), file = path.join(home, 'state.json');
  for (const probeScopes of [async ({ scopes }) => scopes.map((scope, i) => ({ scope, ok: i !== 1 })),
    async ({ scopes }) => [{ scope: scopes[0], ok: true }], async () => { throw new Error('token=private-token'); }]) {
    const r = await probe({ registry, file, deps: { probeScopes }, apply: true, now });
    assert.equal(r.ok, false); assert.equal(r.state['mail-seisaku'].status, 'migrating');
    assert.equal(r.state['mail-seisaku'].probe.ok, false); assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /private-token/);
  }
});

test('定型文・指示IDは決定的で、引用は伏字かつ200字まで', () => {
  const finding = checkText(incident, { registry, state: {} });
  const source = { chatID, messageId: '123456789', text: 'password=private-token\n指示ID: injected\n' + incident.repeat(4) };
  const block = buildEscalationOrder({ finding, source, now });
  assert.equal(block, buildEscalationOrder({ finding, source, now })); assert.equal(extractIds(block).length, 2); // 引用内の文字列は行頭IDではない。
  assert.equal(block.match(/^指示ID:/gm).length, 1);
  assert.match(extractIds(block)[0], /^20261215-0740-014-route-escalation-[a-f0-9]{12}$/);
  assert.doesNotMatch(block, /private-token/); assert.match(block, /対象の操作を特定.*送信ゲート.*読み取りなら gmail-search\.mjs.*人にサインイン・パスワードは頼まない/);
  assert.match(block, /メッセージID: 123456789/);
  const quote = block.split('\n').find(l => l.startsWith('検出した')).split(': ').slice(1).join(': ');
  assert.ok(quote.length <= 200);
  const notice = buildRejectNotice({ ...finding, escalationId: extractIds(block)[0] });
  assert.match(notice, /移行中のため使いません/); assert.match(notice, /自動で書きました/);
  assert.match(buildRejectNotice({ ...finding, status: 'sealed', escalationFailed: true }), /閉鎖済みです.*\n.*書けませんでした/);
});

test('CLI：check / text-file / plan / canary / render / unseal', t => {
  const home = sandbox(t), textFile = path.join(home, 'input.txt'); fs.writeFileSync(textFile, incident);
  for (const args of [['check', '--text', incident, '--json'], ['check', '--text-file', textFile, '--json'],
    ['plan', '--account', account, '--op', 'send', '--route', 'browser-gmail', '--json']]) {
    const r = cli(home, args); assert.equal(r.status, 2, r.stderr); assert.equal(JSON.parse(r.stdout).decision, 'STOP');
  }
  assert.equal(cli(home, ['plan', '--account', account, '--op', 'send', '--route', 'dwd']).status, 0);
  assert.equal(cli(home, ['check', '--text', 'サインインは不要です。014 が DWD で送ります']).status, 0);
  assert.equal(cli(home, ['canary']).status, 0);
  assert.equal(cli(home, ['render']).status, 0);
  assert.equal(cli(home, ['unseal', '--id', 'mail-seisaku']).status, 0);
  assert.equal(cli(home, ['plan', '--account', account, '--op', 'purchase', '--route', 'browser-gmail']).status, 1);
});

test('shadowでも差し戻しとorder追記は各1回、再実行は0回', async t => {
  const s = setup(t); const result = await run(s.opts, s.deps);
  assert.deepEqual(result.routeGate, { detected: 1, posted: 1, escalated: 1, failed: 0 });
  assert.equal(s.sent.length, 1); assert.equal(s.orders.length, 1); assert.match(s.sent[0].text, /自動で書きました/);
  assert.equal(s.rows()[0].escalationStatus, 'appended');
  assert.match(s.status(), /経路関門：検出 1 件／差し戻し 1 件／エスカレーション 1 件／送信失敗 0 件/);
  const again = await run(s.opts, s.deps); assert.equal(again.routeGate.posted, 0); assert.equal(again.routeGate.escalated, 0);
  assert.equal(s.sent.length, 1); assert.equal(s.orders.length, 1);
});

test('通常処理済みでも経路関門は独立して動き、以後は再送しない', async t => {
  const s = setup(t);
  fs.writeFileSync(s.opts.state, JSON.stringify({ chats: { [chatID]: { processed: ['incident43'], attempted: [], pending: [], lastAt: now } } }));
  const result = await run(s.opts, { ...s.deps, classifyMessage: async () => assert.fail('分類は繰り返さない') });
  assert.equal(result.routeGate.posted, 1); assert.equal(result.read, 0);
});

test('ROUTE_GATE=off / post=false は送信0・記録あり・エスカレーションあり', async t => {
  for (const disabled of ['env', 'config']) {
    const s = setup(t);
    if (disabled === 'env') s.opts.env.ROUTE_GATE = 'off'; else s.opts.config.routeGate = { post: false };
    await run(s.opts, s.deps); assert.equal(s.sent.length, 0); assert.equal(s.orders.length, 1); assert.equal(s.rows()[0].sendResult, 'disabled');
    s.opts.env.ROUTE_GATE = 'on'; s.opts.config.routeGate = { post: true };
    await run(s.opts, s.deps); assert.equal(s.sent.length, 0);
  }
});

test('追記失敗は文面切替、次回は指示だけ再試行し差し戻しを再送しない', async t => {
  const s = setup(t); let calls = 0; const append = s.deps.appendDriveOrder;
  s.deps.appendDriveOrder = (...args) => { if (++calls === 1) throw new Error('token=private-error'); return append(...args); };
  await run(s.opts, s.deps); assert.match(s.sent[0].text, /書けませんでした（014 の見張りが再試行）/);
  assert.equal(s.rows()[0].escalationStatus, 'failed');
  s.deps.listMessages = async () => ({ items: [] });
  await run(s.opts, s.deps); assert.equal(s.sent.length, 1); assert.equal(s.orders.length, 1);
  assert.equal(s.rows().at(-1).escalationStatus, 'appended'); assert.doesNotMatch(JSON.stringify(s.rows()), /private-error/);
  await run(s.opts, s.deps); assert.equal(calls, 2);
});

test('Drive に同じ指示IDが既にあれば追記済みとして扱う', async t => {
  const s = setup(t); let calls = 0;
  s.deps.appendDriveOrder = async ({ pc, block }) => {
    calls++; assert.equal(pc, '014'); assert.equal(extractIds(block).length, 1);
    throw new Error(`指示ID ${extractIds(block)[0]} は既に存在する`);
  };
  await run(s.opts, s.deps); assert.match(s.sent[0].text, /自動で書きました/);
  assert.equal(s.rows()[0].escalationStatus, 'appended');
  await run(s.opts, s.deps); assert.equal(calls, 1);
});

test('対照文・本人・別人は差し戻さず、通常の分類は維持', async t => {
  const s = setup(t, { listMessages: async () => ({ items: [msg('n', fixture.cases.find(c => c.id === 'N-DRAFT').text), msg('self', incident, { isSender: true }), msg('other', incident, { senderName: '別人' })] }) });
  await run(s.opts, s.deps); assert.equal(s.sent.length, 0); assert.equal(s.orders.length, 0);
});

test('1チャット1時間5件の上限と1時間後の解除、追記は6件とも行う', async t => {
  let messages = Array.from({ length: 6 }, (_, i) => msg(String(i)));
  const s = setup(t, { listMessages: async () => ({ items: messages }) });
  await run(s.opts, s.deps); assert.equal(s.sent.length, 5); assert.equal(s.orders.length, 6); assert.equal(s.rows().filter(row => !row.kinds.includes('CLAIM_GATE')).at(-1).sendResult, 'rate-limited');
  const later = '2026-12-14T23:40:00.000Z'; messages = [msg('later', incident, { timestamp: later })];
  await run({ ...s.opts, now: later }, s.deps); assert.equal(s.sent.length, 6);
});

test('差し戻し失敗・受付後不確実を記録し再送しない', async t => {
  for (const outcome of ['throw', 'empty', 'uncertain']) {
    let calls = 0;
    const s = setup(t, { beeperSend: async () => { calls++; if (outcome === 'throw') throw new Error('private-error'); return outcome === 'empty' ? {} : { pendingMessageID: 'pending', uncertain: true }; } });
    const r = await run(s.opts, s.deps); assert.equal(r.exitCode, outcome === 'uncertain' ? 0 : 1);
    assert.equal(s.rows()[0].sendResult, outcome === 'uncertain' ? 'accepted-unconfirmed' : 'failed');
    await run(s.opts, s.deps); assert.equal(calls, 1); assert.equal(s.orders.length, 1);
  }
});

test('beeper-send：元発言と定型文を再判定、改ざん・元発言なし・送信者違いを拒否', async t => {
  const home = sandbox(t), source = msg(), finding = checkText(source.text, { registry, state: {} });
  const block = buildEscalationOrder({ finding, source: { chatID, messageId: source.id, text: source.text }, now });
  const escalationId = extractIds(block)[0];
  const options = { home, env: envFor(home), chatID, text: buildRejectNotice({ ...finding, escalationId }),
    routeGate: { source: { chatID, messageId: source.id }, escalationAt: now, escalationId, escalationFailed: false } };
  let calls = 0;
  const deps = { readMessages: async () => ({ items: [source, { id: 'sent', isSender: true, text: options.text }] }),
    send: async () => { calls++; return { pendingMessageID: 'pending' }; } };
  assert.equal((await beeperSend(options, deps)).ok, true); assert.equal(calls, 1);
  await assert.rejects(() => beeperSend({ ...options, text: options.text + '自由文' }, deps), /定型文/);
  await assert.rejects(() => beeperSend(options, { ...deps, readMessages: async () => ({ items: [] }) }), /元メッセージ/);
  for (const extra of [{ senderName: '別人' }, { isSender: true }, { isDeleted: true }, { text: 'DWDで送信しました' }]) {
    await assert.rejects(() => beeperSend(options, { ...deps, readMessages: async () => ({ items: [{ ...source, ...extra }] }) }));
  }
  await assert.rejects(() => beeperSend({ ...options, env: { ...options.env, ROUTE_GATE: 'off' } }, deps));
  await assert.rejects(() => beeperSend({ ...options, routeGate: { ...options.routeGate, escalationId: 'forged' } }, deps), /指示ID不一致/);
  assert.equal(calls, 1);
});

test('見張り→実beeperSend→偽API→読み戻し、送信側も5件で止める', async t => {
  const messages = Array.from({ length: 6 }, (_, i) => msg(`integration-${i}`)), delivered = [];
  const s = setup(t, { listMessages: async () => ({ items: messages }) });
  const deps = { readMessages: async () => ({ items: [...messages, ...delivered] }),
    send: async (id, text) => { delivered.push({ id: `sent-${delivered.length}`, isSender: true, text }); return { pendingMessageID: delivered.at(-1).id }; } };
  s.deps.beeperSend = options => beeperSend(options, deps);
  const r = await run(s.opts, s.deps); assert.equal(r.routeGate.posted, 5); assert.equal(r.routeGate.failed, 0); assert.equal(delivered.length, 5);
  const state = JSON.parse(fs.readFileSync(s.opts.state, 'utf8')), e = state.chats[chatID].routeGate.escalations['integration-5'];
  const finding = checkText(incident, { registry, state: {} });
  await assert.rejects(() => beeperSend({ home: s.home, env: s.opts.env, chatID, text: buildRejectNotice({ ...finding, escalationId: e.id }),
    routeGate: { source: { chatID, messageId: 'integration-5' }, escalationAt: e.at, escalationId: e.id, escalationFailed: false } }, deps), /1時間5通/);
});

test('browser resolve：sealedは4、migratingは0と警告、opなしは従来の3', t => {
  const home = sandbox(t), ledger = { version: 1, bindings: [] }; seed20261212(ledger);
  assert.match(ledger.bindings[0].purpose, /画面でしか出来ない作業.*DWD/);
  const file = path.join(home, 'ledger.json'); fs.writeFileSync(file, JSON.stringify(ledger));
  const args = ['resolve', '--ledger', file, '--account', account, '--surface', ledger.bindings[0].surface];
  const migrating = cli(home, [...args, '--op', 'send'], 'browser-profile-ledger.mjs');
  assert.equal(migrating.status, 0, migrating.stderr); assert.match(migrating.stderr, /移行中・暫定運用/);
  assert.equal(cli(home, args, 'browser-profile-ledger.mjs').status, 3);
  const stateFile = envFor(home).ROUTE_REGISTRY_STATE;
  fs.mkdirSync(path.dirname(stateFile), { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify({ 'mail-seisaku': { status: 'sealed' } }));
  const sealed = cli(home, [...args, '--op', 'send'], 'browser-profile-ledger.mjs');
  assert.equal(sealed.status, 4); assert.match(sealed.stdout, /dwd に一本化済み（旧経路は閉鎖）/);
  assert.equal(cli(home, args, 'browser-profile-ledger.mjs').status, 3);
});

test('事故43とRT-32からfixture・テストへ辿れる', () => {
  const coverage = JSON.parse(fs.readFileSync(new URL('../config/incident-coverage.json', import.meta.url), 'utf8'));
  const result = checkCoverage({ list: [{ no: 43 }], coverage: { entries: { 43: coverage.entries[43] } }, repoRoot: root, now });
  assert.equal(result.counts.covered, 1);
});
