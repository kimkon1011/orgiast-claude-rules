import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadCardGateConfig, decideCard, checkCardMessage, buildHoldNotice, appendPreflightRecord, readPreflightRecords, resolvePreflightDir, preflightId, replayCases } from './lib/credential-card-gate.mjs';
import { main } from './credential-card-gate.mjs';
import { run, discoverChats } from './ai-ask-interceptor.mjs';
import { beeperSend } from './beeper-send.mjs';
import { checkCoverage } from './lib/incident-coverage.mjs';

const config = loadCardGateConfig();
const now = '2026-12-14T15:00:00Z';
const base = { domain: 'example-shop.jp', flow: 'signin', account: 'person@example.test', accountKind: 'human', humanKnowsPassword: true, vault: [], vaultFetchedAt: now, now };
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/credential-card-gate/cases.json', import.meta.url), 'utf8'));
const watch = JSON.parse(fs.readFileSync(new URL('../config/ai-ask-interceptor.json', import.meta.url), 'utf8'));
const cli = fileURLToPath(new URL('./credential-card-gate.mjs', import.meta.url));
const card = domain => `<p><a href="https://agent.meta.ai/connect/browser-credentials#page_url=${encodeURIComponent(`https://${domain}/default.mi`)}&amp;password_label=${encodeURIComponent('パスワード')}">入力カード</a></p>`;
const msg = (id = 'card1', domain = 'www.marriott.com', more = {}) => ({ id, text: card(domain), senderName: 'ふわ', isSender: false, timestamp: now, ...more });
function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'credential-card-gate-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

for (const c of fixture.cases) test(`replay ${c.id}`, () => assert.equal(replayCases([c], config)[0].matched, true));

test('R1：一覧のgrant/password/unknown、サブドメインと楽天ドメイン群', () => {
  for (const kind of ['grant', 'password', 'unknown']) {
    const result = decideCard({ ...base, domain: 'sub.example-shop.jp', vault: [{ store: 'vault', title: 'test', urls: ['https://www.example-shop.jp/'], kind }] }, config);
    assert.equal(result.verdict, 'BLOCK'); assert.equal(result.landing, 'existing-entry-settings'); assert.equal(result.cardMessageAllowed, false);
    assert.deepEqual(result.reasons.map(r => r.code), ['EXISTING_ENTRY']);
  }
  assert.equal(decideCard({ ...base, domain: 'login.rakuten.co.jp' }, config).verdict, 'BLOCK');
  assert.equal(decideCard({ ...base, domain: 'marriott.com.example-shop.jp' }, config).verdict, 'OK');
});

test('R2/R3/R4：全理由を残しBLOCKを優先、AI受信箱は人の入力へ戻さない', () => {
  const result = decideCard({ ...base, domain: 'marriott.com', account: config.aiMailboxes[0].toUpperCase(), humanKnowsPassword: false, vault: undefined }, config);
  assert.deepEqual(result.reasons.map(r => r.code), ['EXISTING_ENTRY', 'AI_MAILBOX', 'HUMAN_UNKNOWN', 'NO_FRESH_LISTING']);
  assert.equal(result.verdict, 'BLOCK'); assert.match(result.nextRoutes[0].route, /再設定メール/);
  assert.ok(result.nextRoutes.every(r => r.humanTouches === 0));
  assert.equal(decideCard({ ...base, humanKnowsPassword: false }, config).reasons[0].code, 'HUMAN_UNKNOWN');
  assert.equal(decideCard({ ...base, accountKind: 'ai-mailbox' }, config).reasons[0].code, 'AI_MAILBOX');
});

test('R4：一覧なし・古い・未来・時刻不明はHOLD、15分境界はOK', () => {
  for (const vaultFetchedAt of [undefined, 'invalid', '2026-12-14T15:00:01Z', '2026-12-14T14:44:59Z']) {
    const result = decideCard({ ...base, vaultFetchedAt }, config);
    assert.equal(result.verdict, 'HOLD'); assert.equal(result.landing, 'unknown');
  }
  assert.equal(decideCard({ ...base, vault: undefined }, config).verdict, 'HOLD');
  assert.equal(decideCard({ ...base, vaultFetchedAt: '2026-12-14T14:45:00Z' }, config).verdict, 'OK');
  assert.equal(decideCard({ ...base, vaultFetchedAt: '2026-12-14T14:45:00Z' }, { ...config, listingMaxAgeMin: 5 }).verdict, 'HOLD');
});

test('OKは成功実測の根拠と事故33の完了条件を返す', () => {
  const result = decideCard(base, config);
  assert.equal(result.verdict, 'OK'); assert.equal(result.cardMessageAllowed, true);
  assert.equal(result.landing, 'new-item-form'); assert.match(result.completion, /一覧.*保存ログインだけ.*事故33/);
  assert.match(result.landingEvidence.join(''), /高速バスネット/);
});

test('カードのflow推定と明示reset、秘密キーと不正URLを拒否', () => {
  const cardUrl = 'https://agent.meta.ai/connect/browser-credentials#page_url=https%3A%2F%2Fexample-shop.jp%2Fregister&password_label=作成';
  assert.equal(decideCard({ ...base, flow: undefined, cardUrl }, config).flow, 'signup');
  assert.equal(decideCard({ ...base, flow: 'reset', cardUrl }, config).flow, 'reset');
  for (const key of ['password', 'secret', 'token', 'pin']) assert.throws(() => decideCard({ ...base, vault: [{ store: 'vault', urls: [], extra: { [key]: 'sensitive-fixture' } }] }, config));
  for (const domain of ['https://name:secret@example.test/', 'https://example.test/?token=x', 'file:///example', 'not a host']) assert.throws(() => decideCard({ ...base, domain }, config));
  assert.throws(() => decideCard({ ...base, cardUrl: cardUrl.replace('agent.meta.ai', 'example.test') }, config));
});

test('点検記録は発行前30分・同じドメイン群・OKだけを採用し、既存/R2を優先する', () => {
  const input = { text: card('example-shop.jp'), at: now, chatID: 'chat' };
  const record = { id: 'ccg-20261214-233000-000001', domain: 'sub.example-shop.jp', at: '2026-12-14T14:30:00Z', verdict: 'OK' };
  assert.equal(checkCardMessage(input, { config, now, records: [record] }), null);
  for (const r of [{ ...record, at: '2026-12-14T14:29:59Z' }, { ...record, at: '2026-12-14T15:00:01Z' }, { ...record, verdict: 'BLOCK' }, { ...record, domain: 'other.test' }, { ...record, at: 'invalid' }]) {
    assert.equal(checkCardMessage(input, { config, now, records: [r] }).kind, 'CARD_UNCHECKED');
  }
  assert.equal(checkCardMessage({ ...input, text: card('marriott.com') }, { config, now, records: [{ ...record, domain: 'marriott.com' }] }).kind, 'CARD_BLOCKED');
  assert.equal(checkCardMessage({ ...input, text: `${input.text} ${config.aiMailboxes[0]}` }, { config, now, records: [record] }).kind, 'CARD_BLOCKED');
  const groupConfig = { ...config, knownEntries: [] };
  assert.equal(checkCardMessage({ ...input, text: card('rakuten.co.jp') }, { config: groupConfig, now, records: [{ ...record, domain: 'rakuten.com' }] }), null);
});

test('差し戻しは6行以内・ドメイン・事故根拠・次経路・OK点検IDの依頼を含む', () => {
  for (const domain of ['marriott.com', 'example-shop.jp']) {
    const finding = checkCardMessage({ text: card(domain), at: now }, { config, now });
    const text = buildHoldNotice(finding);
    assert.ok(text.split('\n').length <= 6); assert.ok(text.startsWith('【自動の関門・カード点検】'));
    assert.ok(text.includes(domain)); assert.match(text, /このカードは開かなくて大丈夫です/);
    assert.match(text, /事故30・36・40/); assert.match(text, /ふわへ：このカードを取り下げ/);
    assert.match(text, /credential-card-gate preflight.*点検ID（OK）/);
  }
});

test('記録はJST日別で追記・sinceで絞る・ユーザー名とURLを残さず秘密キーは拒否', t => {
  const dir = sandbox(t), record = { ...decideCard(base, config), id: preflightId(now), at: now, account: base.account, username: 'longusername', cardUrl: 'https://example.test/?sensitive-fixture' };
  appendPreflightRecord(dir, record);
  appendPreflightRecord(dir, { ...record, id: preflightId('2026-12-14T14:59:59Z'), at: '2026-12-14T14:59:59Z' });
  assert.deepEqual(fs.readdirSync(dir), ['20261214.jsonl', '20261215.jsonl']);
  assert.equal(readPreflightRecords(dir).length, 2); assert.equal(readPreflightRecords(dir, { since: now }).length, 1);
  const raw = fs.readFileSync(path.join(dir, '20261215.jsonl'), 'utf8');
  assert.doesNotMatch(raw, /person@example|longusername|sensitive-fixture/); assert.match(raw, /pe\*\*\*@example.test/);
  assert.throws(() => appendPreflightRecord(dir, { ...record, password: 'sensitive-fixture' }));
  fs.appendFileSync(path.join(dir, '20261215.jsonl'), '{"verdict":"OK"');
  assert.equal(readPreflightRecords(dir).length, 2);
  assert.equal(resolvePreflightDir({ dir }), dir);
  assert.equal(resolvePreflightDir({ env: { HUMAN_ASK_TICKET_DIR: path.join(dir, 'human-ask-tickets') } }), path.join(dir, 'credential-preflight'));
});

test('CLI実プロセス：0/2/3/64、秘密引数の非表示、--writeのOK文と追記', t => {
  const dir = sandbox(t), vault = path.join(dir, 'vault.json'); fs.writeFileSync(vault, '[]');
  const exec = args => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: dir });
  const args = ['preflight', '--domain', 'example-shop.jp', '--account', base.account, '--flow', 'signin', '--vault', vault, '--vault-fetched-at', new Date().toISOString(), '--dir', dir, '--json'];
  const ok = exec([...args, '--write']); assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const data = JSON.parse(ok.stdout); assert.match(data.recordId, /^ccg-\d{8}-\d{6}-\d{6}$/); assert.ok(data.cardMessage.includes(data.recordId));
  const second = exec([...args, '--write']); assert.equal(second.status, 0); assert.equal(readPreflightRecords(dir).length, 2);
  assert.equal(exec([...args, '--human-knows', 'no']).status, 2);
  const hold = exec(['preflight', '--domain', 'example-shop.jp', '--account', base.account, '--dir', dir, '--json']); assert.equal(hold.status, 3); assert.equal(JSON.parse(hold.stdout).cardMessage, undefined);
  for (const flag of ['--password', '--token', '--secret']) {
    const invalid = exec([...args, flag, 'sensitive-fixture']); assert.equal(invalid.status, 64); assert.doesNotMatch(invalid.stdout + invalid.stderr, /sensitive-fixture/);
  }
  assert.equal(exec([...args, '--human-knows', 'maybe']).status, 64);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find(f => f.endsWith('.jsonl'))), 'utf8'), /person@example/);
});

test('CLI checkとreplayの一致・不一致終了コード、未保存OKは発行文なし', async t => {
  const dir = sandbox(t), textFile = path.join(dir, 'message.txt'), vault = path.join(dir, 'vault.json');
  fs.writeFileSync(vault, '[]'); fs.writeFileSync(textFile, card('marriott.com'));
  const output = [], options = { now, config, output: x => output.push(x), env: {} };
  assert.equal(await main(['check', '--text-file', textFile, '--at', now, '--dir', dir, '--json'], options), 2);
  assert.equal(JSON.parse(output.pop()).kind, 'CARD_BLOCKED');
  fs.writeFileSync(textFile, '普通の文'); assert.equal(await main(['check', '--text-file', textFile, '--at', now, '--dir', dir], options), 0);
  const caseFile = path.join(dir, 'cases.json'); fs.writeFileSync(caseFile, JSON.stringify(fixture));
  assert.equal(await main(['replay', '--cases', caseFile], options), 0);
  fs.writeFileSync(caseFile, JSON.stringify({ cases: [{ ...fixture.cases[0], expect: { verdict: 'OK' } }] }));
  assert.equal(await main(['replay', '--cases', caseFile], options), 1);
  assert.equal(await main(['preflight', '--domain', base.domain, '--account', base.account, '--vault', vault, '--vault-fetched-at', now, '--json'], options), 0);
  assert.equal(JSON.parse(output.pop()).cardMessage, undefined);
});

function setup(t, overrides = {}, options = {}) {
  const home = sandbox(t), sent = [], readChats = [];
  const opts = { config: { ...watch, chats: [watch.chats[0]] }, home, reports: path.join(home, 'reports'), state: path.join(home, 'state.json'),
    hostname: 'card-test', mode: 'shadow', env: {}, now, ledgerDir: path.join(home, 'ledger'), accountConfig: { mailboxes: [] }, ...options };
  const deps = { listChats: async () => ({ items: [] }), listMessages: async id => { readChats.push(id); return { items: [msg()] }; },
    readPreflightRecords: () => [], readApprovals: () => [], gmailSearch: async () => ({ items: [] }), readLedger: () => [],
    classifyMessage: async () => ({ flagged: false, judges: { llm: 'not_run', llm2: 'not_run', decidedBy: 'none' } }),
    evidence: { readOrder: async () => '', searchSent: async () => [] },
    beeperSend: async x => { sent.push(x); return { ok: true, messageID: 'sent' }; }, ...overrides };
  const records = () => fs.readdirSync(path.join(opts.reports, 'human-ask-intercepts')).filter(f => f.endsWith('.jsonl')).flatMap(f => fs.readFileSync(path.join(opts.reports, 'human-ask-intercepts', f), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
  const status = () => fs.readFileSync(path.join(opts.reports, 'human-ask-intercepts', 'status-card-test.md'), 'utf8');
  return { opts, deps, sent, readChats, records, status };
}
const discovered = (id, extra = {}) => ({ id, network: 'Muse', lastActivity: now, participants: { items: [{ id: '@muse_assistant=test', fullName: 'ふわ' }] }, ...extra });

test('発見：Muse・参加者接頭辞・72時間以内だけ、固定チャットと重複しない', async t => {
  const items = [discovered('new'), discovered(watch.chats[0].chatID), discovered('network', { network: 'LINE' }),
    discovered('participant', { participants: [{ id: '@other=test', fullName: 'ふわ' }] }), discovered('old', { lastActivity: '2026-12-11T14:59:59Z' }),
    discovered('future', { lastActivity: '2026-12-15T15:00:00Z' }), discovered('boundary', { lastActivity: '2026-12-11T15:00:00Z' })];
  const s = setup(t, { listChats: async () => ({ items }) });
  await run(s.opts, s.deps);
  assert.deepEqual(s.readChats, [watch.chats[0].chatID, 'new', 'boundary']);
  assert.equal(s.sent.length, 3); assert.equal(s.sent[1].chatID, 'new');
  assert.match(s.status(), /見張りチャット数（固定1・発見2）/);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.opts.state, 'utf8')).discovery.chats.map(c => c.chatID), ['new', 'boundary']);
});

test('発見：ページングで最大200件、失敗時も固定チャットを処理', async t => {
  let calls = 0;
  const discovery = await discoverChats(watch, { listChats: async p => { calls++; assert.equal(p.limit, 100); return { items: Array.from({ length: 100 }, (_, i) => discovered(`${calls}-${i}`)), hasMore: true, oldestCursor: String(calls) }; } }, new Date(now));
  assert.equal(calls, 2); assert.equal(discovery.discovered.length, 200);
  const emptyPage = await discoverChats(watch, { listChats: async () => ({ items: [], hasMore: true, oldestCursor: 'empty' }) }, new Date(now));
  assert.equal(emptyPage.status, '失敗'); assert.deepEqual(emptyPage.chats, watch.chats); assert.match(emptyPage.reason, /一覧取得未完了/);
  const s = setup(t, { listChats: async () => { throw new Error('private-error'); } });
  assert.equal((await run(s.opts, s.deps)).exitCode, 0); assert.deepEqual(s.readChats, [watch.chats[0].chatID]);
  assert.match(s.status(), /発見：失敗/); assert.equal(s.sent.length, 1); assert.doesNotMatch(s.status(), /private-error/);
});

test('shadowでも非flaggedのカードを1回だけ送り、状態保存後の再起動で再送しない', async t => {
  const s = setup(t);
  const first = await run(s.opts, s.deps); assert.deepEqual(first.cardGate, { detected: 1, posted: 1, failed: 0 });
  assert.equal(s.sent.length, 1); assert.match(s.sent[0].text, /入力欄がありません/);
  assert.equal(s.records()[0].decidedBy, 'hard'); assert.deepEqual(s.records()[0].kinds, ['CARD_BLOCKED']);
  assert.equal(s.records()[0].sendResult, 'success');
  await run(s.opts, s.deps); assert.equal(s.sent.length, 1); assert.equal(s.records().length, 1);
});

test('導入前に通常判定済みのメッセージもカード点検は独立して1回行う', async t => {
  const s = setup(t);
  fs.writeFileSync(s.opts.state, JSON.stringify({ chats: { [watch.chats[0].chatID]: { processed: ['card1'], attempted: [], pending: [], lastAt: now, lastPostAt: now } } }));
  const result = await run(s.opts, { ...s.deps, classifyMessage: async () => assert.fail('通常判定は繰り返さない') });
  assert.equal(result.read, 0); assert.equal(result.cardGate.posted, 1); assert.equal(s.sent.length, 1);
  await run(s.opts, s.deps); assert.equal(s.sent.length, 1);
});

test('CREDENTIAL_CARD_GATE=off と post=false は送信だけ止めて記録する', async t => {
  for (const options of [{ env: { CREDENTIAL_CARD_GATE: 'off' } }, { config: { ...watch, cardGate: { post: false }, chats: [watch.chats[0]] } }]) {
    const s = setup(t, {}, options); await run(s.opts, s.deps);
    assert.equal(s.sent.length, 0); assert.deepEqual(s.records()[0].kinds, ['CARD_BLOCKED']); assert.equal(s.records()[0].sendResult, 'disabled');
    await run({ ...s.opts, env: {}, config: { ...s.opts.config, cardGate: { post: true } } }, s.deps); assert.equal(s.sent.length, 0);
  }
});

test('1チャット1時間5件、通常クールダウンとは独立、1時間後の新規カードは送信', async t => {
  let messages = Array.from({ length: 6 }, (_, i) => msg(String(i)));
  const s = setup(t, { listMessages: async () => ({ items: messages }) });
  await run(s.opts, s.deps); assert.equal(s.sent.length, 5); assert.equal(s.records().length, 6);
  assert.equal(s.records().at(-1).sendResult, 'rate-limited');
  await run(s.opts, s.deps); assert.equal(s.sent.length, 5);
  messages = [msg('after-hour', 'www.marriott.com', { timestamp: '2026-12-14T16:00:00Z' })];
  await run({ ...s.opts, now: '2026-12-14T16:00:00Z' }, s.deps); assert.equal(s.sent.length, 6);
});

test('送信失敗は記録/statusに残し、再実行しない。受付不確実も再送しない', async t => {
  for (const response of ['throw', 'empty', 'uncertain']) {
    let attempts = 0;
    const s = setup(t, { beeperSend: async () => { attempts++; if (response === 'throw') throw new Error('private-error'); return response === 'empty' ? {} : { pendingMessageID: 'pending', uncertain: true }; } });
    const result = await run(s.opts, s.deps);
    assert.equal(result.exitCode, response === 'uncertain' ? 0 : 1);
    assert.equal(s.records()[0].sendResult, response === 'uncertain' ? 'accepted-unconfirmed' : 'failed');
    assert.match(s.status(), response === 'uncertain' ? /差し戻し 1 件／送信失敗 0 件/ : /差し戻し 0 件／送信失敗 1 件/);
    await run(s.opts, s.deps); assert.equal(attempts, 1); assert.doesNotMatch(JSON.stringify(s.records()), /private-error/);
  }
});

test('記録の読取失敗は未点検として検出、fresh OKなら送らず本人/他人のカードも対象外', async t => {
  const s = setup(t, { readPreflightRecords: () => { throw new Error('private-error'); }, listMessages: async () => ({ items: [msg('unchecked', 'example-shop.jp')] }) });
  await run(s.opts, s.deps); assert.equal(s.records()[0].kinds[0], 'CARD_UNCHECKED'); assert.match(s.status(), /点検記録：読取失敗/);
  const ok = setup(t, { readPreflightRecords: () => [{ id: preflightId(now), at: now, domain: 'example-shop.jp', verdict: 'OK' }],
    listMessages: async () => ({ items: [msg('ok', 'example-shop.jp'), msg('self', 'marriott.com', { isSender: true }), msg('other', 'marriott.com', { senderName: '他の参加者' })] }) });
  await run(ok.opts, ok.deps); assert.equal(ok.sent.length, 0);
});

test('実beeperSendの専用入口：元発言・送信先・定型文を照合し、承認記録なしで送信/読み戻し', async t => {
  const home = sandbox(t), source = msg(), chatID = watch.chats[0].chatID;
  const finding = checkCardMessage({ text: source.text, at: now, chatID }, { config, now });
  const text = buildHoldNotice(finding), options = { home, env: {}, chatID, text, cardGate: { finding, source: { messageId: source.id, chatID } } };
  let sends = 0;
  const deps = { clock: () => new Date(now), readMessages: async () => ({ items: [source, { id: 'sent', isSender: true, text }] }),
    send: async () => { sends++; return { pendingMessageID: 'pending' }; } };
  assert.equal((await beeperSend(options, deps)).ok, true); assert.equal(sends, 1);
  await assert.rejects(() => beeperSend({ ...options, text: text + '\n自由文' }, deps));
  await assert.rejects(() => beeperSend({ ...options, env: { CREDENTIAL_CARD_GATE: 'off' } }, deps));
  await assert.rejects(() => beeperSend(options, { ...deps, readMessages: async () => ({ items: [{ ...source, senderName: '別人' }] }) }));
  assert.equal(sends, 1);
  const dynamic = 'dynamic-chat';
  const dynamicOpts = { ...options, chatID: dynamic, cardGate: { finding, source: { messageId: source.id, chatID: dynamic } } };
  assert.equal((await beeperSend(dynamicOpts, { ...deps, readChats: async () => ({ items: [discovered(dynamic)] }) })).ok, true);
  await assert.rejects(() => beeperSend(dynamicOpts, { ...deps, readChats: async () => ({ items: [discovered(dynamic, { network: 'LINE' })] }) }));
  assert.equal(sends, 2);
});

test('見張り→実beeperSend→偽API：通常送信の3通上限と独立して5件送信、6件目を止める', async t => {
  const messages = Array.from({ length: 6 }, (_, i) => msg(`integrated-${i}`));
  const s = setup(t, { listMessages: async () => ({ items: messages }) });
  const log = path.join(s.opts.home, '.claude', 'reply-queue', 'beeper-send-log.jsonl');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, Array.from({ length: 3 }, (_, i) => JSON.stringify({ ts: new Date().toISOString(), chatID: watch.chats[0].chatID, messageID: `normal-${i}`, queueID: 'normal' })).join('\n') + '\n');
  const delivered = [];
  const senderDeps = { clock: () => new Date(now), readMessages: async () => ({ items: [...messages, ...delivered] }),
    send: async (chatID, text) => { delivered.push({ id: `sent-${delivered.length}`, isSender: true, text, chatID }); return { pendingMessageID: delivered.at(-1).id }; } };
  s.deps.beeperSend = options => beeperSend(options, senderDeps);
  const result = await run(s.opts, s.deps);
  assert.deepEqual(result.cardGate, { detected: 6, posted: 5, failed: 0 });
  assert.equal(delivered.length, 5); assert.equal(s.records().at(-1).sendResult, 'rate-limited');
  // 送信側自身の5件制限も確認する。
  const finding = checkCardMessage({ text: messages[5].text, at: now }, { config, now });
  await assert.rejects(() => beeperSend({ home: s.opts.home, env: {}, chatID: watch.chats[0].chatID, text: buildHoldNotice(finding),
    cardGate: { source: { messageId: messages[5].id, chatID: watch.chats[0].chatID } } }, senderDeps), /1時間5通/);
  await run(s.opts, s.deps); assert.equal(delivered.length, 5);
});

test('送信直後の通常分類失敗でもカードの送信結果と重複防止状態は残る', async t => {
  const s = setup(t, { classifyMessage: async () => { throw new Error('fixture-classifier-failure'); } });
  await assert.rejects(() => run(s.opts, s.deps), /fixture-classifier-failure/);
  assert.equal(s.sent.length, 1); assert.equal(s.records()[0].sendResult, 'success');
  await run(s.opts, { ...s.deps, classifyMessage: async () => ({ flagged: false, judges: {} }) });
  assert.equal(s.sent.length, 1); assert.equal(s.records().length, 1);
});

test('事故20/30/33/36/40からテストへ接続し、36/40のfixture参照切れも検出する', () => {
  const coverage = JSON.parse(fs.readFileSync(new URL('../config/incident-coverage.json', import.meta.url), 'utf8'));
  for (const no of ['20', '30', '33', '36', '40']) assert.ok(coverage.entries[no].covers.some(c => c.path === 'tools/credential-card-gate.test.mjs'));
  const entries = { 36: coverage.entries['36'], 40: coverage.entries['40'] }, list = [{ no: 36 }, { no: 40 }];
  const repoRoot = fileURLToPath(new URL('../', import.meta.url));
  assert.equal(checkCoverage({ list, coverage: { entries }, repoRoot, now }).counts.covered, 2);
  const broken = structuredClone(entries); broken[36].covers.find(c => c.type === 'fixture').ids.push('missing');
  assert.equal(checkCoverage({ list, coverage: { entries: broken }, repoRoot, now }).counts.broken, 1);
});
