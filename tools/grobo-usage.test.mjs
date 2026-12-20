import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadUsageConfig, isNullReport, weekWindow, guardGroboSend, usageDir, writeJSON, readJSONL, recordGroboAccepted, budgetDecision, prefixHash } from './lib/grobo-usage-guard.mjs';
import { safeMessage, readWakeMessages, reconcileWakes, summarize, collectUsage, morningLine, releaseHeld } from './grobo-usage.mjs';

const now = Date.parse('2026-12-01T00:00:00Z');
const config = { ...loadUsageConfig(), chatIDs: ['grobo'], weeklyBudget: 100, humanRequestSources: ['verified-human'] };
function fixture(t, count = 0) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-usage-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  writeJSON(path.join(usageDir(home), 'state.json'), { complete: true, week: weekWindow(now, config), count, usagePercent: count, observedAt: new Date(now - 1000).toISOString() });
  return home;
}
for (const text of ['見回り済み、新規0件', '[GROBO-URGENT] 見回り済み、新規0件', '異常なし', '変化なし', '特になし', 'STATUS:NO_CHANGE', 'ふわ：見回り済み。新着０件、異常なし。']) {
  test(`中身なしを抑止: ${text}`, () => assert.equal(isNullReport(text), true));
}
for (const text of ['新規1件あり', '新規0件。判断依頼あり', '新規0件だが異常報告あり', '異常なし。ただし期限は明日', '変化なし https://example.com', '異常なし。本当に大丈夫？', '新規0件。サーバが落ちた', 'STATUS:NO_CHANGE\n支払額が変わった', '[GROBO-URGENT] 新規0件。復旧してください', '新規0件。未返信２件']) {
  test(`本物・未知の追記を通す: ${text}`, () => assert.equal(isNullReport(text), false));
}
test('週境界はJSTの設定曜日・分を保持', () => {
  assert.equal(weekWindow(Date.parse('2026-12-02T09:34:59+09:00'), config).start, '2026-11-25T00:35:00.000Z');
  assert.equal(weekWindow(Date.parse('2026-12-02T09:35:00+09:00'), config).start, '2026-12-02T00:35:00.000Z');
});
test('70/85/95境界と送信元、本文だけでは人と推測しない', () => {
  const check = (count, text = '判断依頼', sender = 'bot') => budgetDecision({ count, text, sender, config });
  assert.equal(check(69), null); assert.equal(check(70), null); assert.equal(check(84), null);
  assert.equal(check(85), 'budget_hold'); assert.equal(check(94, '[GROBO-URGENT] 依頼'), null);
  assert.equal(check(95, '[GROBO-URGENT] kim本人からの依頼'), 'budget_hold');
  assert.equal(check(95, '[GROBO-URGENT] 依頼', 'verified-human'), null);
  assert.equal(check(95, '依頼', 'verified-human'), 'budget_hold');
});
test('95%で許可リストが空ならURGENTを通す', () => {
  assert.equal(budgetDecision({ count: 95, text: '[GROBO-URGENT] 復旧', sender: 'bot', config: { ...config, humanRequestSources: [] } }), null);
});
test('抑止ログは時刻・送り手・理由・先頭40字ハッシュだけ', t => {
  const home = fixture(t), text = '見回り済み、新規0件';
  assert.equal(guardGroboSend({ home, config, now, chatID: 'grobo', text, sender: 'test' }).suppressed, 'null_report');
  const rows = readJSONL(path.join(usageDir(home), 'suppressed.jsonl'));
  assert.deepEqual(Object.keys(rows[0]), ['ts', 'sender', 'reason', 'prefixHash']);
  assert.equal(rows[0].prefixHash, prefixHash(text)); assert.ok(!JSON.stringify(rows).includes(text));
  assert.equal(guardGroboSend({ home, config, now, chatID: 'other', text }), null);
});
test('古い集計はfail-openで記録し、中身なしは引き続き抑止する', t => {
  const home = fixture(t, 84), args = { home, config, now, chatID: 'grobo', text: '新規1件' };
  assert.equal(guardGroboSend(args), null);
  assert.equal(guardGroboSend({ ...args, inFlight: 1 }).suppressed, 'budget_hold');
  recordGroboAccepted({ ...args, sender: 'bot', messageID: 'one' });
  assert.equal(guardGroboSend(args).suppressed, 'budget_hold');
  assert.equal(guardGroboSend({ ...args, now: now + 3 * 3600_000 }), null);
  assert.equal(readJSONL(path.join(usageDir(home), 'guard-events.jsonl')).at(-1).event, 'stale_open');
  assert.equal(guardGroboSend({ ...args, text: '見回り済み、新規0件', now: now + 3 * 3600_000 }).suppressed, 'null_report');
});
test('budget_holdを本文ごと保留し、リセット前は送らず後は古い順に再送する', async t => {
  const home = fixture(t, 85), args = { home, config, now, chatID: 'grobo', text: '判断依頼', sender: 'bot' };
  const held = guardGroboSend(args);
  assert.equal(held.error, 'grobo_budget_hold');
  const heldDir = path.join(usageDir(home), 'held');
  assert.equal(fs.readdirSync(heldDir).length, 1);
  assert.match(fs.readFileSync(path.join(heldDir, fs.readdirSync(heldDir)[0]), 'utf8'), /判断依頼/);
  let sent = 0;
  assert.deepEqual(await releaseHeld({ home, config, now, send: async () => { sent++; } }), { sent: 0, suppressed: 0, pending: 1 });
  const result = await releaseHeld({ home, config, now: Date.parse(held.resetAt) + 1, send: async () => { sent++; return { pendingMessageID: 'p' }; } });
  assert.deepEqual(result, { sent: 1, suppressed: 0, pending: 0 }); assert.equal(sent, 1);
  fs.writeFileSync(path.join(heldDir, 'later-null.json'), JSON.stringify({ chatID: 'grobo', text: '見回り済み、新規0件', resetAt: held.resetAt }));
  assert.deepEqual(await releaseHeld({ home, config, now: Date.parse(held.resetAt) + 1, send: async () => { sent++; } }), { sent: 0, suppressed: 1, pending: 0 });
  assert.equal(sent, 1);
});
test('保留後に宛先が設定から外れた場合は再送せず保留を維持する', async t => {
  const home = fixture(t, 85);
  const held = guardGroboSend({ home, config, now, chatID: 'grobo', text: '判断依頼' });
  const result = await releaseHeld({ home, config: { ...config, chatIDs: ['other'] },
    now: Date.parse(held.resetAt) + 1, send: async () => assert.fail('設定外の宛先に再送') });
  assert.deepEqual(result, { sent: 0, suppressed: 0, pending: 1 });
});
test('95%以上で通したURGENTを日報件数に記録する', t => {
  const home = fixture(t, 95), emptyHumanConfig = { ...config, humanRequestSources: [] };
  assert.equal(guardGroboSend({ home, config: emptyHumanConfig, now, chatID: 'grobo', text: '[GROBO-URGENT] 復旧', sender: 'bot' }), null);
  assert.equal(readJSONL(path.join(usageDir(home), 'guard-events.jsonl'))[0].event, 'urgent_open');
  writeJSON(path.join(usageDir(home), 'collector-heartbeat.json'), { ts: new Date(now).toISOString(), complete: true });
  const report = morningLine({ home, config: emptyHumanConfig, now });
  assert.equal(report.code, 0); assert.match(report.line, /95%以上URGENT通過1件/);
});
test('ページ送り・重複除去・返信除外・欠けたページは失敗', async () => {
  const msg = { id: '1', timestamp: new Date(now).toISOString(), isSender: true, text: '秘密の本文' };
  let n = 0;
  const rows = await readWakeMessages('grobo', now - 1000, { read: async (_, query) => {
    if (!n++) return { items: [msg], hasMore: true, oldestCursor: 'next' };
    assert.equal(query.cursor, 'next');
    return { items: [msg, { ...msg, id: '2', isSender: false }], hasMore: false };
  } });
  assert.equal(rows.length, 1); assert.ok(!JSON.stringify(rows).includes('秘密の本文'));
  await assert.rejects(readWakeMessages('grobo', now, { read: async () => ({ items: [msg], hasMore: true, oldestCursor: 'same' }) }), /did not advance/);
});
test('中継ログと履歴は二重計上せず送り手を突き合わせる', () => {
  const m = safeMessage({ id: '1', timestamp: new Date(now).toISOString(), text: '依頼' }, 'grobo');
  const rows = reconcileWakes([m, m], [{ ...m, sender: 'PC011' }], config);
  assert.equal(rows.length, 1); assert.equal(rows[0].sender, 'PC011');
  assert.equal(summarize(rows, [], config, now).count, 1);
});
test('集計は無変化ならMDを保ち、heartbeatだけ更新、通知は日1件', async t => {
  const home = fixture(t), reportPath = path.join(home, 'latest.md');
  let fp, commits = 0, notices = 0;
  const change = { fingerprint: JSON.stringify, gate: (_, i) => ({ changed: i.fingerprint !== fp }), commit: (_, i) => { fp = i.fingerprint; commits++; }, recordRun: () => {} };
  const messages = Array.from({ length: 70 }, (_, i) => ({ id: String(i), timestamp: new Date(now - 100).toISOString(), isSender: true, text: '要判断' }));
  const args = { home, config, now, reportPath, change, gatewayRows: [], read: async () => ({ items: messages, hasMore: false }), notify: async o => { assert.equal(o.kind, 'info'); notices++; } };
  await collectUsage(args); const first = fs.readFileSync(reportPath, 'utf8');
  await collectUsage({ ...args, now: now + 1000 });
  assert.equal(fs.readFileSync(reportPath, 'utf8'), first); assert.equal(commits, 1); assert.equal(notices, 1);
  assert.ok(!fs.readFileSync(path.join(usageDir(home), 'state.json'), 'utf8').includes('要判断'));
  assert.equal(morningLine({ home, config, now: now + 1000 }).code, 2);
  guardGroboSend({ home, config, now: now + 1000, chatID: 'grobo', text: '変化なし' });
  assert.equal(morningLine({ home, config, now: now + 1000 }).code, 0);
  assert.match(morningLine({ home, config, now: now + 27 * 3600_000 }).line, /検知停止/);
});
test('読取失敗は集計heartbeatを進めない・前週抑止は件数だけ', async t => {
  const home = fixture(t), stateFile = path.join(usageDir(home), 'state.json'), before = fs.readFileSync(stateFile, 'utf8');
  await assert.rejects(collectUsage({ home, config, now, gatewayRows: [], read: async () => { throw new Error('offline'); } }), /offline/);
  assert.equal(fs.readFileSync(stateFile, 'utf8'), before);
  const previous = new Date(Date.parse(weekWindow(now, config).start) - 1000).toISOString();
  assert.equal(summarize([], [{ ts: previous, reason: 'budget_hold' }], config, now).previousBudgetHolds, 1);
});
