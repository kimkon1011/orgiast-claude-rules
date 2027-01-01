import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildAppended, extractIds, verifyAppend } from './order-append.mjs';
import { normalizeToStandardBlocks, parseOrders } from './order-poll-standard.mjs';
import { parseOrderEntries, pickedEvidence, pickupEvidence, pickAliveTarget, readUsageCap, heartbeatFresh, classifyEntry, buildReissueBlock, renderStatus, lintChaseReport, runCli, driveDeps } from './order-pickup-watch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'order-pickup-watch');
const NOW = Date.parse('2026-12-12T12:16:00+09:00');
const CONFIG = { pickupMinutes: 30, takeoverMinutes: 120, staleMinutes: 45, backlogMinutes: 180, fallback: { '004': '011' }, lookbackHours: 72 };
const fixtureText = name => fs.readFileSync(path.join(FIXTURE, name), 'utf8');

test('Drive中継の413後はローカル鍵で直接GETした本文を返す', async () => {
  const proxyError = Object.assign(new Error('channel gws: HTTP 413 response_too_large'), { status: 413 });
  let tokenCalls = 0;
  let directCalls = 0;
  const io = await driveDeps({
    getOrderDriveToken: async () => 'proxy-token',
    findOrderDriveFile: async () => ({ id: 'large-file', modifiedTime: '2026-12-24T00:00:00Z' }),
    driveApi: async () => { throw proxyError; },
    getLocalGoogleToken: async options => { tokenCalls++; assert.equal(options.impersonate, 'seisaku-team@orgiast.jp'); return 'local-token'; },
    directFetch: async (_url, options) => { directCalls++; assert.equal(options.headers.Authorization, 'Bearer local-token'); return { ok: true, text: async () => '大きな指示' }; },
  });
  assert.equal((await io.read('order-011.md')).text, '大きな指示');
  assert.equal(tokenCalls, 1);
  assert.equal(directCalls, 1);
});

test('Drive中継の413後にローカル鍵が無ければ元のエラーを投げる', async () => {
  const proxyError = Object.assign(new Error('channel gws: HTTP 413 response_too_large'), { status: 413 });
  const io = await driveDeps({
    getOrderDriveToken: async () => 'proxy-token',
    findOrderDriveFile: async () => ({ id: 'large-file', modifiedTime: '2026-12-24T00:00:00Z' }),
    driveApi: async () => { throw proxyError; },
    getLocalGoogleToken: async () => null,
    directFetch: async () => assert.fail('直接GETは呼ばない'),
  });
  await assert.rejects(io.read('order-011.md'), error => error === proxyError);
});

function classify(id, now = NOW, extra = {}) {
  const entry = parseOrderEntries(fixtureText('order-004.md')).find(item => item.id === id);
  entry.pc = '004';
  const skippedPast = parseOrderEntries(fixtureText('order-004.md')).find(item => item.id === '20261212-0820-004-gb479-minpaku-daily');
  return classifyEntry(entry, { now, picked: null, heartbeatFresh: true, skippedPast, ackDeployed: false, resolved: null, actions: [], config: CONFIG, ...extra });
}

test('実データ再現: 後の0820が拾われた0730は再発行し、期限2時間未満なら引き取り要請', () => {
  assert.deepEqual(classify('20261212-0730-004-lahaina-beds24-apply'), { state: 'unpicked', exit: 'action', actionPlan: { type: 'reissue-canonical', pc: '004' }, reason: '読み飛ばし（後の指示 20261212-0820-004-gb479-minpaku-daily は拾われている）' });
  const late = classify('20261212-0730-004-lahaina-beds24-apply', Date.parse('2026-12-12T16:30:00+09:00'));
  assert.equal(late.actionPlan.type, 'takeover-request');
  assert.equal(late.exit, 'escalation');
});

test('canonicalはpicked、実績報告と追記はnotice', () => {
  const entries = parseOrderEntries(fixtureText('order-004.md'));
  assert.equal(pickedEvidence({ id: entries[1].id, summaryText: fixtureText('summary-004.md'), latestText: '' }), 'summary');
  assert.equal(entries.find(x => x.id.includes('topup-done')).kind, 'notice');
  assert.equal(entries.find(x => x.id.includes('jimoty-chase')).kind, 'notice');
});

test('ackのexecutedまたはlaunchedにある指示はpicked', () => {
  const id = '20261212-1050-014-human-ask-all-incidents';
  assert.equal(pickedEvidence({ id, ack: { executed: [id], launched: [] } }), 'ack');
  assert.equal(pickedEvidence({ id, ack: { executed: [], launched: [id] } }), 'ack');
});

test('後続も未着手ならbacklog、ack配備済みで時間超過した場合だけ振替', () => {
  const entry = parseOrderEntries('## 指示 20261212-0700-004-a\n本文')[0];
  entry.pc = '004';
  const base = { now: Date.parse('2026-12-12T12:16:00+09:00'), picked: null, heartbeatFresh: true, skippedPast: null, resolved: null, actions: [], config: CONFIG };
  const withoutAck = classifyEntry(entry, { ...base, ackDeployed: false });
  assert.equal(withoutAck.state, 'backlog');
  assert.deepEqual(withoutAck.actionPlan, { type: 'wait-backlog' });
  const withAck = classifyEntry(entry, { ...base, ackDeployed: true });
  assert.equal(withAck.state, 'backlog');
  assert.deepEqual(withAck.actionPlan, { type: 'reassign', pc: '011' });
});

test('期限の3書式と本日中をJSTで解釈する', () => {
  const text = ['## 指示 20261212-0700-004-a', '期限: 2026-12-12 18:00 JST', '## 20261212-0800-004-b（ふわ発注・期限2026-12-13 12:00）', '本文', '## 指示 20261212-0900-004-c', '期限 2026/12/14 10:30', '## 指示 20261212-1000-004-d', '本日中が期限'].join('\n');
  const rows = parseOrderEntries(text);
  assert.deepEqual(rows.map(x => new Date(x.deadline).toISOString()), ['2026-12-12T09:00:00.000Z', '2026-12-13T03:00:00.000Z', '2026-12-14T01:30:00.000Z', '2026-12-12T14:59:00.000Z']);
});

test('期限まで40分なら下限10分でunpicked', () => {
  const [entry] = parseOrderEntries('## 指示 20261212-1000-004-short\n期限: 2026-12-12 10:40'); entry.pc = '004';
  assert.equal(classifyEntry(entry, { now: Date.parse('2026-12-12T10:10:00+09:00'), picked: null, heartbeatFresh: true, pollerReadsCanonical: true, resolved: null, actions: [], config: CONFIG }).state, 'unpicked');
});

function copyFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-pickup-watch-test-'));
  fs.cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}

test('--actを2回実行しても再発行は1件で標準ポーラーが読める', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const args = ['--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--act'];
  await runCli(args); await runCli(args);
  const text = fs.readFileSync(path.join(dir, 'order-004.md'), 'utf8');
  assert.equal((text.match(/order-pickup-watch・元ID/g) ?? []).length, 1);
  const parsed = parseOrders(normalizeToStandardBlocks(text)).filter(x => x.id.endsWith('-r1'));
  assert.equal(parsed.length, 1);
  assert.match(parsed[0].body, /元の指示 20261212-0730-004-lahaina-beds24-apply/);
  assert.match(parsed[0].body, /着手前に summary-004\.md/);
});

test('state消失後に再発行IDが既存でも成功としてstateへ記録する', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const args = ['--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--act'];
  await runCli(args);
  fs.rmSync(path.join(dir, 'order-pickup-state.json'));
  const result = await runCli(args);
  const text = fs.readFileSync(path.join(dir, 'order-004.md'), 'utf8');
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'order-pickup-state.json'), 'utf8'));
  const id = '20261212-0730-004-lahaina-beds24-apply';
  assert.equal(result.ok, true);
  assert.equal(state.actions[id].length, 1);
  assert.equal(state.actions[id][0].type, 'reissue-canonical');
  assert.equal(state.actions[id][0].newId, `${id}-r1`);
  assert.equal(state.actions[id][0].orderId, `${id}-r1`);
  assert.equal((text.match(new RegExp(`^## 再発行指示 ${id}-r1`, 'gm')) ?? []).length, 1);
});

test('append失敗をaction-failedにして他の指示の行動を続ける', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const secondId = '20261212-0800-004-second-action';
  fs.appendFileSync(path.join(dir, 'order-004.md'), `\n## 指示ID: ${secondId}\n指示ID: ${secondId}\n期限: 2026-12-13 18:00\n別の指示\n`, 'utf8');
  const appended = [];
  const result = await runCli(['--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--act'], {
    append: async (pc, block) => {
      const orderId = extractIds(block)[0];
      if (orderId.includes('lahaina')) throw new Error('注入したappend失敗');
      appended.push(orderId);
      return { pc, orderId };
    },
  });
  const failedId = '20261212-0730-004-lahaina-beds24-apply';
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems.find(problem => problem.id === failedId), { id: failedId, problem: 'action-failed', error: '注入したappend失敗' });
  assert.deepEqual(appended, [`${secondId}-r1`]);
  assert.equal(result.actions.some(action => action.id === secondId), true);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'order-pickup-state.json'), 'utf8'));
  assert.equal(state.actions[failedId], undefined);
  assert.equal(state.actions[secondId][0].newId, `${secondId}-r1`);
  assert.match(fs.readFileSync(path.join(dir, 'order-pickup-status.md'), 'utf8'), /実行失敗: 注入したappend失敗/);
});

test('後続appendの前にstateを保存し、最終保存失敗後も再発行を重複させない', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.appendFileSync(path.join(dir, 'summary-004.md'), '\n20261211-2120-004-jimoty-auth-approved 着手済み\n', 'utf8');
  const firstId = '20261212-0730-004-lahaina-beds24-apply';
  const secondId = '20261212-0800-004-second-action';
  fs.appendFileSync(path.join(dir, 'order-004.md'), `\n## 指示ID: ${secondId}\n期限: 2026-12-13 18:00\n別の指示\n`, 'utf8');
  const args = ['--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--act'];
  const statePath = path.join(dir, 'order-pickup-state.json');
  let stateWrites = 0;
  let beforeSecond;
  await assert.rejects(runCli(args, {
    append: async (pc, block) => {
      const orderId = extractIds(block)[0];
      if (orderId === `${secondId}-r1`) beforeSecond = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      fs.appendFileSync(path.join(dir, `order-${pc}.md`), `\n---\n${block}`, 'utf8');
      return { pc, orderId };
    },
    write: async (name, text) => {
      if (name === 'order-pickup-state.json' && ++stateWrites === 3) throw new Error('注入した最終state保存失敗');
      fs.writeFileSync(path.join(dir, name), text, 'utf8');
    },
  }), /注入した最終state保存失敗/);
  assert.equal(beforeSecond.actions[firstId][0].newId, `${firstId}-r1`);
  assert.equal(beforeSecond.actions[secondId], undefined);
  const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.equal(saved.actions[secondId][0].newId, `${secondId}-r1`);
  const result = await runCli(args);
  assert.equal(result.ok, true);
  const text = fs.readFileSync(path.join(dir, 'order-004.md'), 'utf8');
  for (const id of [firstId, secondId]) assert.equal((text.match(new RegExp(`^## 再発行指示 ${id}-r1`, 'gm')) ?? []).length, 1);
});

test('行動直後のstate保存失敗を記録し、次の指示と最終保存を続ける', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.appendFileSync(path.join(dir, 'summary-004.md'), '\n20261211-2120-004-jimoty-auth-approved 着手済み\n', 'utf8');
  const firstId = '20261212-0730-004-lahaina-beds24-apply';
  const secondId = '20261212-0800-004-second-action';
  fs.appendFileSync(path.join(dir, 'order-004.md'), `\n## 指示ID: ${secondId}\n期限: 2026-12-13 18:00\n別の指示\n`, 'utf8');
  let stateWrites = 0;
  const result = await runCli(['--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--act'], {
    write: async (name, text) => {
      if (name === 'order-pickup-state.json' && ++stateWrites === 1) throw new Error('注入したstate保存失敗');
      fs.writeFileSync(path.join(dir, name), text, 'utf8');
    },
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems, [{ id: firstId, problem: 'action-failed', error: '注入したstate保存失敗' }]);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'order-pickup-state.json'), 'utf8'));
  for (const id of [firstId, secondId]) assert.equal(state.actions[id][0].newId, `${id}-r1`);
  assert.match(fs.readFileSync(path.join(dir, 'order-pickup-status.md'), 'utf8'), /実行失敗: 注入したstate保存失敗/);
});

test('CLIはoutbox失敗後も他の指示を実行し、JSONと終了コード2を返す', t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.appendFileSync(path.join(dir, 'summary-004.md'), '\n20261211-2120-004-jimoty-auth-approved 着手済み\n', 'utf8');
  const failedId = '20261212-0800-004-outbox-failure';
  const nextId = '20261212-0900-004-after-outbox';
  fs.appendFileSync(path.join(dir, 'order-004.md'), `\n## 指示ID: ${failedId}\n期限: 2026-12-12 13:00\n引き取り要請\n\n## 指示ID: ${nextId}\n期限: 2026-12-13 18:00\n別の指示\n`, 'utf8');
  const laterId = '20261212-1000-004-later-picked';
  fs.appendFileSync(path.join(dir, 'order-004.md'), `\n## 指示ID: ${laterId}\n後続\n`, 'utf8');
  fs.appendFileSync(path.join(dir, 'summary-004.md'), `\n${laterId} 着手済み\n`, 'utf8');
  fs.writeFileSync(path.join(dir, 'push-outbox'), 'ディレクトリを作れない状態', 'utf8');
  const child = spawnSync(process.execPath, [path.join(HERE, 'order-pickup-watch.mjs'), '--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--act'], { windowsHide: true, encoding: 'utf8' });
  assert.equal(child.status, 2, child.stderr);
  const result = JSON.parse(child.stdout);
  assert.equal(result.ok, false);
  assert.equal(result.problems.length, 1);
  assert.equal(result.problems[0].id, failedId);
  assert.equal(result.problems[0].problem, 'action-failed');
  assert.ok(result.problems[0].error);
  assert.equal(result.actions.some(action => action.id === nextId), true);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'order-pickup-state.json'), 'utf8'));
  assert.equal(state.actions[failedId], undefined);
  assert.equal(state.actions[nextId][0].newId, `${nextId}-r1`);
  const status = fs.readFileSync(path.join(dir, 'order-pickup-status.md'), 'utf8');
  assert.ok(status.split('\n').find(line => line.startsWith(`| ${failedId} |`)).includes('実行失敗: '));
});

test('maxActionsPerRun=2なら5件中2件だけ実行し残りを次回へ送る', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ids = Array.from({ length: 5 }, (_, index) => `20261212-0${index + 1}00-004-limit-${index}`);
  const later = '20261212-1100-004-picked-after-limits';
  fs.writeFileSync(path.join(dir, 'order-004.md'), [...ids.map(id => `## 指示ID: ${id}\n期限: 2026-12-13 18:00\n本文`), `## 指示ID: ${later}\n後続`].join('\n\n'));
  fs.writeFileSync(path.join(dir, 'summary-004.md'), `${later} 着手済み\n`);
  const result = await runCli(['--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--act'], { config: { maxActionsPerRun: 2 } });
  assert.equal(result.actions.length, 2);
  const status = fs.readFileSync(path.join(dir, 'order-pickup-status.md'), 'utf8');
  assert.equal((status.match(/上限のため次回/g) ?? []).length, 3);
});

test('再発行後の時間超過はfallbackへ振替、心拍が古ければ最初から振替', () => {
  const at = '2026-12-12T02:30:00.000Z';
  const after = classify('20261212-0730-004-lahaina-beds24-apply', Date.parse('2026-12-12T12:16:00+09:00'), { actions: [{ type: 'reissue-canonical', pc: '004', at }] });
  assert.deepEqual(after.actionPlan, { type: 'reassign', pc: '011' });
  const stale = classify('20261212-0730-004-lahaina-beds24-apply', NOW, { heartbeatFresh: false });
  assert.deepEqual(stale.actionPlan, { type: 'reassign', pc: '011' });
  assert.equal(heartbeatFresh(Date.parse('2026-12-12T03:10:00Z'), NOW, 45), true);
});

test('--resolve後はresolvedで行動しない', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await runCli(['--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--resolve', '20261212-0730-004-lahaina-beds24-apply', '--by', 'ふわ', '--evidence', 'DONE', '--act']);
  const result = await runCli(['--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00']);
  assert.equal(result.counts.resolved, 1);
  assert.equal(result.actions.some(x => x.id === '20261212-0730-004-lahaina-beds24-apply'), false);
});

test('追いかけ報告lintはreport-onlyとmissingを検出する', () => {
  const id = '20261212-0730-004-lahaina-beds24-apply';
  assert.equal(lintChaseReport(`${id} は担当側の未起動が原因で、働きかけを続けます`, { statusRows: [] })[0].problem, 'report-only');
  assert.deepEqual(lintChaseReport(`${id} → 再発行 ${id}-r1`, { statusRows: [] }), []);
  assert.equal(lintChaseReport('別件', { statusRows: [{ id, state: 'unpicked' }] })[0].problem, 'missing');
});

test('statusはoverdueを先頭にしpickedは件数だけ', () => {
  const text = renderStatus([
    { id: 'picked-id', pc: '004', state: 'picked', exit: 'done', placedAt: NOW, deadline: null, reason: '済' },
    { id: 'normal-id', pc: '004', state: 'unpicked', exit: 'action', placedAt: NOW, deadline: null, reason: '未着手' },
    { id: 'overdue-id', pc: '004', state: 'unpicked-overdue', exit: 'escalation', placedAt: NOW, deadline: NOW - 1, reason: '期限超過' },
  ], { now: NOW });
  assert.ok(text.indexOf('overdue-id') < text.indexOf('normal-id'));
  assert.equal(text.includes('| picked-id |'), false);
  assert.match(text, /picked: 1件/);
  assert.match(renderStatus([], { now: NOW, undeployedPcs: ['014'] }), /^受領記録が未配備のPC: 014/);
});

test('buildReissueBlockは振替IDと引継ぎ文を作る', () => {
  const entry = { id: '20261212-0730-004-a', pc: '004', body: '## 20261212-0730-004-a（元見出し）\n指示ID: 20261212-0730-004-a\n元本文' };
  const block = buildReissueBlock({ entry, newId: `${entry.id}-to011-r1`, pc: '011', reason: '心拍が古い', reassign: true });
  assert.match(block, /^## 再発行指示 .*to011-r1/);
  assert.match(block, /担当 004 のポーラー停止のため 011 で代行/);
  assert.match(block, /--- 以下、元の指示の本文 ---/);
  assert.match(block, /■ 20261212-0730-004-a（元見出し）/);
  assert.match(block, /元の指示ID 20261212-0730-004-a/);
  assert.deepEqual(extractIds(block), [`${entry.id}-to011-r1`]);
});

test('fixtureの全taskを再発行・振替しても新IDだけを1件抽出する', () => {
  const tasks = parseOrderEntries(fixtureText('order-004.md')).filter(entry => entry.kind === 'task');
  assert.ok(tasks.some(entry => /^## 指示 /.test(entry.heading)), '見出しだけの書式がfixtureに必要');
  assert.ok(tasks.some(entry => /指示ID\s*[:：]/.test(entry.body)), '指示ID書式がfixtureに必要');
  for (const entry of tasks) {
    entry.pc = '004';
    for (const reassign of [false, true]) {
      const pc = reassign ? '011' : '004';
      const newId = `${entry.id}${reassign ? '-to011' : ''}-r99`;
      const block = buildReissueBlock({ entry, newId, pc, reason: '回帰テスト', reassign });
      assert.deepEqual(block.split('\n').slice(0, 2), [
        `## 再発行指示 ${newId}（order-pickup-watch・元ID ${entry.id}）`,
        `指示ID: ${newId}`,
      ]);
      assert.deepEqual(extractIds(block), [newId], newId);
    }
  }
});

test('標準ポーラーは再発行を1件として読み、元本文から元IDの別ブロックを増やさない', () => {
  const before = fixtureText('order-004.md');
  const entry = parseOrderEntries(before).find(item => item.id === '20261212-1720-004-minpaku-beds24-account-check');
  entry.pc = '004';
  const parsedBefore = parseOrders(normalizeToStandardBlocks(before));
  assert.equal(parsedBefore.filter(item => item.id === entry.id).length, 1);
  for (const reassign of [false, true]) {
    const pc = reassign ? '011' : '004';
    const newId = `${entry.id}${reassign ? '-to011' : ''}-r1`;
    const block = buildReissueBlock({ entry, newId, pc, reason: '読み飛ばし', reassign });
    const parsedAfter = parseOrders(normalizeToStandardBlocks(`${before}\n---\n${block}`));
    assert.equal(parsedAfter.filter(item => item.id === newId).length, 1);
    const body = parsedAfter.find(item => item.id === newId).body;
    assert.match(body, /--- 以下、元の指示の本文 ---/);
    assert.match(body, /Beds24アカウントについて確認する/);
    assert.ok(body.includes(`元の指示 ${entry.id} が 004 のポーラーに拾われていません`));
    assert.ok(body.includes(`着手前に summary-${pc}.md`));
    assert.equal(parsedAfter.filter(item => item.id === entry.id).length, 1);
    // parseOrders は同一IDを結合するため、件数だけでは誤分割を検出できない。
    assert.deepEqual(parsedAfter.filter(item => item.id !== newId), parsedBefore);
  }
});

test('order-append実装でfixtureへ追記した結果を問題なしと検証する', () => {
  const before = fixtureText('order-004.md');
  for (const entry of parseOrderEntries(before).filter(item => item.kind === 'task')) {
    entry.pc = '004';
    for (const reassign of [false, true]) {
      const pc = reassign ? '011' : '004';
      const newId = `${entry.id}${reassign ? '-to011' : ''}-r1`;
      const block = buildReissueBlock({ entry, newId, pc, reason: '読み飛ばし', reassign });
      const after = buildAppended(before, block);
      assert.deepEqual(extractIds(block), [newId]);
      assert.equal(after.slice(0, before.length), before);
      assert.deepEqual(verifyAppend(before, after, newId), [], newId);
      const parsedBefore = parseOrders(normalizeToStandardBlocks(before));
      const parsedAfter = parseOrders(normalizeToStandardBlocks(after));
      assert.equal(parsedAfter.filter(item => item.id === newId).length, 1);
      assert.deepEqual(parsedAfter.filter(item => item.id !== newId), parsedBefore);
    }
  }
});

test('元本文の全見出しレベル・字下げ・全角コロン・行内の指示IDを無害化する', () => {
  const id = '20261212-0730-004-original';
  const entry = {
    id, pc: '004',
    body: [
      '元本文の開始',
      ...Array.from({ length: 6 }, (_, i) => ` \t${'#'.repeat(i + 1)} ${id}（見出し）`),
      `指示ID\t： ${id}`,
      `参照: 指示ID:${id} と 指示ID ： ${id}`,
      '元本文の終わり',
    ].join('\r\n'),
  };
  const block = buildReissueBlock({ entry, newId: `${id}-r1`, pc: '004', reason: '回帰テスト' });
  assert.deepEqual(extractIds(block), [`${id}-r1`]);
  assert.equal((block.match(/^ \t■ /gm) ?? []).length, 6);
  assert.equal((block.match(/元の指示ID/g) ?? []).length, 3);
  const parsed = parseOrders(normalizeToStandardBlocks(block));
  assert.deepEqual(parsed.map(item => item.id), [`${id}-r1`]);
  assert.match(parsed[0].body, /元本文の開始/);
  assert.match(parsed[0].body, /元本文の終わり/);
});

test('fixture CLIはネットワークなしでJSONを返す', () => {
  const output = execFileSync(process.execPath, [path.join(HERE, 'order-pickup-watch.mjs'), '--fixture-dir', FIXTURE, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00'], { windowsHide: true, encoding: 'utf8' });
  const result = JSON.parse(output);
  assert.equal(result.counts.unpicked, 1);
  assert.equal(result.counts.picked, 1);
  assert.equal(result.counts.notice, 2);
  assert.equal(result.actions.find(x => x.id.includes('0730')).type, 'reissue-canonical');
});

test('Drive依存は注入でき、実ネットワークへ出ない', async () => {
  let calls = 0;
  const deps = { getOrderDriveToken: async () => 'mock', findOrderDriveFile: async () => null, driveApi: async () => { calls++; throw new Error('書き込みは呼ばれない'); } };
  // pcsを空にすれば状態ファイルの検索だけで完了し、注入した検索関数以外を呼ばない。
  const result = await runCli(['--pcs', '', '--now', '2026-12-12T12:16:00+09:00'], deps);
  assert.equal(result.ok, true);
  assert.equal(calls, 0);
});

test('pickupEvidence は summary、終了、起動の順に優先し、証跡なしは null', () => {
  const id = '20261217-0900-014-test.work';
  const safe = '20261217-0900-014-test_work';
  const latestText = `- 指示ID：${id}`;
  const ack = { done: [safe], launched: [safe] };
  assert.equal(pickupEvidence({ id, summaryText: id, latestText, ack }), 'summary');
  assert.equal(pickupEvidence({ id, latestText, ack }), 'done-unrecorded');
  assert.equal(pickupEvidence({ id, ack: { done: [id] } }), 'done-unrecorded');
  assert.equal(pickupEvidence({ id, latestText }), 'launched');
  for (const record of [{ executed: [id] }, { launched: [id] }, { launched: [safe] }]) {
    assert.equal(pickupEvidence({ id, ack: record }), 'launched');
  }
  assert.equal(pickupEvidence({ id, latestText: `${latestText}-other` }), null);
  assert.equal(pickedEvidence({ id, latestText, ack }), 'latest');
});

test('起動猶予は配置から45分。期限付きは配置から期限の1/4、下限10分', () => {
  const entry = { id: '20261217-0900-004-start', pc: '004', placedAt: NOW, deadline: null };
  const at = (minutes, extra = {}) => classifyEntry(entry, {
    now: NOW + minutes * 60_000, evidence: 'launched', launchedAt: NOW + 5 * 60_000,
    heartbeatFresh: false, freshByPc: { '011': true }, config: CONFIG, ...extra,
  });
  assert.equal(at(44).state, 'launched');
  assert.equal(at(44).exit, 'none');
  assert.deepEqual(at(45).actionPlan, { type: 'reassign', pc: '011' });
  assert.match(at(45).reason, /起動したが summary に記録なし/);
  assert.deepEqual(at(46, { freshByPc: {} }).actionPlan, { type: 'list-only' });
  assert.equal(at(35, { config: { ...CONFIG, launchGraceMinutes: 35 } }).state, 'unpicked');
  assert.equal(at(46, { picked: 'ack', evidence: undefined }).state, 'picked');
  entry.deadline = NOW + 80 * 60_000;
  assert.equal(at(19).state, 'launched');
  assert.equal(at(20).actionPlan.type, 'reassign');
  entry.deadline = NOW + 20 * 60_000;
  assert.equal(at(9).state, 'launched');
  assert.equal(at(10).actionPlan.type, 'reassign');
});

test('000 の kaizen-073 は起動後も無記録なら 011 へ振り替え、全停止ならふわに要請', () => {
  const id = '20261216-1945-000-kaizen-073-takeover';
  const entry = { id, pc: '000', placedAt: Date.parse('2026-12-17T08:26:00+09:00'), deadline: Date.parse('2026-12-17T12:00:00+09:00') };
  const base = {
    now: Date.parse('2026-12-17T11:00:00+09:00'), heartbeatFresh: false, launchedAt: null,
    evidence: pickupEvidence({ id, ack: { launched: [id] } }),
    config: { ...CONFIG, fallback: { '000': '011' } }, freshByPc: { '000': false, '011': true },
  };
  const result = classifyEntry(entry, base);
  assert.equal(result.exit, 'action');
  assert.deepEqual(result.actionPlan, { type: 'reassign', pc: '011' });
  assert.match(result.reason, /起動したが summary に記録なし/);
  const stopped = classifyEntry(entry, { ...base, freshByPc: { '000': false, '011': false } });
  assert.equal(stopped.exit, 'escalation');
  assert.deepEqual(stopped.actionPlan, { type: 'takeover-request', to: 'fuwa' });
  const after = classifyEntry(entry, { ...base, now: entry.deadline + 1, actions: [{ type: 'reassign', pc: '011', at: new Date(base.now).toISOString() }] });
  assert.equal(after.state, 'unpicked-overdue');
  assert.equal(after.actionPlan.type, 'wait-after-action');
});

test('振り替え候補から自分と停止中のPCを除き、fallback、hubOrderの順で選ぶ', () => {
  const config = { ...CONFIG, hubOrder: ['004', '011', '000', '018'] };
  const freshByPc = { '004': true, '011': true, '000': true, '018': true };
  assert.equal(pickAliveTarget('004', { config, freshByPc }), '011');
  freshByPc['011'] = false;
  assert.equal(pickAliveTarget('004', { config, freshByPc }), '000');
  freshByPc['000'] = false;
  assert.equal(pickAliveTarget('004', { config, freshByPc }), '018');
  freshByPc['018'] = false;
  assert.equal(pickAliveTarget('004', { config, freshByPc }), null);
});

test('期限の80%で順番待ちを打ち切り、backlogMinutes と引き取り要請の時間を待たない', () => {
  const entry = { pc: '004', placedAt: NOW, deadline: NOW + 15 * 60 * 60_000 };
  const options = { now: NOW + 12 * 60 * 60_000, config: { ...CONFIG, backlogMinutes: 1000 }, heartbeatFresh: true, ackDeployed: true, freshByPc: { '011': true } };
  assert.equal(classifyEntry(entry, { ...options, now: options.now - 1 }).actionPlan.type, 'wait-backlog');
  assert.deepEqual(classifyEntry(entry, options).actionPlan, { type: 'reassign', pc: '011' });
  assert.equal(classifyEntry(entry, { ...options, freshByPc: {} }).actionPlan.type, 'takeover-request');
});

test('014 の kct-purchase-redo は終了済みで summary がなくても振り替えない', () => {
  const id = '20261215-1006-014-kct-purchase-redo';
  const evidence = pickupEvidence({ id, ack: { done: [id] }, summaryText: '' });
  const entry = { id, pc: '014', placedAt: NOW - 120 * 60_000, deadline: NOW - 1 };
  assert.deepEqual(classifyEntry(entry, { now: NOW, evidence, config: CONFIG, heartbeatFresh: false, freshByPc: { '011': true } }), {
    state: 'done-unrecorded', exit: 'done', actionPlan: null, reason: '終了コード0だが summary に記録なし',
  });
});

test('催促のIDと見出しを notice にし、本文中の言及だけでは除外しない', () => {
  const entries = parseOrderEntries([
    '## 指示 20261216-0645-014-overdue-chase-33',
    '## 指示 20261216-0646-014-work-chase-2',
    '## 指示 20261216-0647-014-work-chase',
    '## 催促の連絡', '指示ID: 20261216-0648-014-reminder',
    '## 指示 20261216-0649-014-work', '催促の件数を調査',
  ].join('\n'));
  assert.deepEqual(entries.map(entry => entry.kind), ['notice', 'notice', 'notice', 'notice', 'task']);
});

function deadlineFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-deadline-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  const id = '20261217-0826-000-work';
  const now = '2026-12-17T11:30:00+09:00';
  write('order-000.md', `## 指示 ${id}\n期限: 2026-12-17 12:00\n本文\n`);
  write('order-pickup-ack-000.json', JSON.stringify({ launched: [id] }));
  write('latest-order-poll-011.md', '稼働中');
  write('latest-order-poll-011.modified', now);
  const args = ['--act', '--fixture-dir', dir, '--now', now, '--pcs', '000,011'];
  return { dir, id, args, write, read };
}

test('期限前の明示と振り替えは --act を2回実行しても1回。自動明示自体を着手と誤認しない', async t => {
  const { dir, id, args, read, write } = deadlineFixture(t);
  await runCli([...args, '--dry-run']);
  assert.equal(fs.existsSync(path.join(dir, 'summary-000-append.md')), false);
  const first = await runCli(args);
  const newId = `${id}-to011-r1`;
  assert.equal(first.actions[0].newId, newId);
  const text = read('summary-000-append.md');
  assert.match(text, /## 期限前の自動明示 2026-12-17 11:30 JST（order-pickup-watch）/);
  assert.ok(text.includes(`- ${id}（000・期限 2026-12-17 12:00 JST）: 理由=起動したが summary に記録なし`));
  assert.ok(text.includes(` ／ 次の手=011 へ振り替え（新ID ${newId}）`));
  write('summary-000.md', text);
  const second = await runCli(args);
  assert.equal(second.actions[0].type, 'wait-after-action');
  assert.equal(read('summary-000-append.md'), text);
  assert.equal(text.split('\n').filter(line => line.startsWith(`- ${id}（`)).length, 1);
  assert.equal(JSON.parse(read('order-pickup-state.json')).explained[id], '2026-12-17T02:30:00.000Z');
  assert.deepEqual(extractIds(read('order-011.md')), [newId]);
});

test('明示は一括追記し、失敗したら再試行する。起動と終了未記録は集計と表に残す', async t => {
  const { args, write, read, id } = deadlineFixture(t);
  const done = '20261217-0800-000-completed';
  const launched = '20261217-1125-000-launched';
  const other = '20261217-0827-000-other';
  write('order-000.md', read('order-000.md') + [other, done, launched].map(key => `## 指示 ${key}\n期限: 2026-12-17 12:00\n`).join(''));
  write('order-pickup-ack-000.json', JSON.stringify({ done: [done], launched: [launched] }));
  const config = { maxActionsPerRun: 1, fallback: {}, hubOrder: [] };
  await assert.rejects(runCli(args, { config, appendSummary() { throw new Error('追記失敗'); } }), /追記失敗/);
  assert.deepEqual(JSON.parse(read('order-pickup-state.json')).explained, {});
  const calls = [];
  const result = await runCli(args, { config, appendSummary: text => calls.push(text) });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes(`- ${id}（`));
  assert.ok(calls[0].includes(`- ${other}（`));
  assert.equal(calls[0].match(/次の手=振り替え先なし（全PCの心拍停止または未着手が上限超過）/g)?.length, 2);
  assert.equal(JSON.parse(read('order-pickup-state.json')).actions[id][0].type, 'takeover-request');
  assert.equal(calls[0].includes(done), false);
  assert.equal(result.counts.launched, 1);
  assert.equal(result.counts['done-unrecorded'], 1);
  const status = read('order-pickup-status.md');
  assert.match(status, /\| launched \| none \|/);
  assert.match(status, /\| done-unrecorded \| done \|/);
});

test('自動明示の追記後に state の保存だけが失敗しても同じ行を追記しない', async t => {
  const { args, read, write, id } = deadlineFixture(t);
  await assert.rejects(runCli(args, {
    write(name, text) {
      if (name === 'order-pickup-state.json' && JSON.parse(text).explained[id]) throw new Error('明示後の保存失敗');
      write(name, text);
    },
  }), /明示後の保存失敗/);
  const before = read('summary-000-append.md');
  assert.ok(before.includes(`- ${id}（`));
  await runCli(args);
  assert.equal(read('summary-000-append.md'), before);
  assert.ok(JSON.parse(read('order-pickup-state.json')).explained[id]);
});

test('未着手42件の000を飛ばし、上限以下の011だけを選ぶ', () => {
  const config = { hubOrder: ['000', '011'] };
  const freshByPc = { '000': true, '011': true };
  const pendingByPc = { '000': 42, '011': 3 };
  const options = { config, freshByPc, pendingByPc };
  assert.equal(pickAliveTarget('004', options), '011');
  pendingByPc['011'] = 10;
  assert.equal(pickAliveTarget('004', options), '011');
  config.targetMaxPending = 9;
  assert.equal(pickAliveTarget('004', options), null);
  const entry = { id: '20261212-0900-004-work', pc: '004', placedAt: NOW - 3600000, deadline: null };
  assert.deepEqual(classifyEntry(entry, { ...options, now: NOW }).actionPlan, { type: 'list-only' });
  entry.deadline = NOW + 60000;
  assert.deepEqual(classifyEntry(entry, { ...options, now: NOW }).actionPlan, { type: 'takeover-request', to: 'fuwa' });
});

test('期限なしのinboundと24時間超の指示は状態を保ち、再発行も振り替えもしない', () => {
  const entry = { id: '20261212-0900-004-inbound-mail', pc: '004', placedAt: NOW - 3600000, deadline: null };
  const options = { now: NOW, config: CONFIG, freshByPc: { '011': true }, heartbeatFresh: false };
  for (const extra of [{}, { heartbeatFresh: true, skippedPast: { id: 'later' } }, { heartbeatFresh: true }]) {
    const result = classifyEntry(entry, { ...options, ...extra });
    assert.equal(result.state, extra.heartbeatFresh && !extra.skippedPast ? 'backlog' : 'unpicked');
    assert.deepEqual(result.actionPlan, { type: 'list-only' });
    assert.match(result.reason, /（自動振り替え対象外）$/);
  }
  entry.placedAt = NOW - 24 * 3600000 - 1;
  assert.equal(classifyEntry({ ...entry, deadline: NOW + 60000 }, options).actionPlan.type, 'reassign');
  entry.id = '20261211-1216-004-work';
  assert.equal(classifyEntry(entry, options).actionPlan.type, 'list-only');
  entry.placedAt++;
  assert.equal(classifyEntry(entry, options).actionPlan.type, 'reassign');
  assert.equal(classifyEntry(entry, { ...options, config: { ...CONFIG, actionLookbackHours: 12 } }).actionPlan.type, 'list-only');
});

test('後から読む011が上限超過なら振り替えず、期限前に次の手を1回だけ明示する', async t => {
  const { args, write, read, id } = deadlineFixture(t);
  const orders = Array.from({ length: 11 }, (_, i) => '## 指示 20261217-1000-011-inbound-mail-' + i + '\n本文\n').join('');
  write('order-011.md', orders);
  const first = await runCli(args);
  assert.equal(first.counts.backlog, 11);
  assert.deepEqual(first.actions.map(a => a.type), ['takeover-request']);
  await runCli(args);
  assert.equal(read('order-011.md'), orders);
  assert.deepEqual(Object.keys(JSON.parse(read('order-pickup-state.json')).actions), [id]);
  const summary = read('summary-000-append.md');
  assert.equal(summary.split(id).length - 1, 1);
  assert.ok(summary.includes('次の手=振り替え先なし（全PCの心拍停止または未着手が上限超過）→ 000 の summary で金さん・ふわに見える状態。担当PCの復旧待ち'));
});

const capNow = '2026-12-15T12:46:00+09:00';
const capId = '20261215-1245-018-cr-switch-stall';
function usage(weekly, reset = '2026-12-17 02:00', at = '2026-12-15 12:40') {
  return `<!-- USAGE-SUMMARY:START -->
- 取得時刻: ${at} JST
- 5時間枠: 100%（リセット 2026-12-15 14:00 JST）
- 週間枠: ${weekly}%（リセット ${reset} JST）
<!-- USAGE-SUMMARY:END -->`;
}

function usageFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-cap-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content);
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  for (const pc of ['018', '011', '000']) {
    write(`latest-order-poll-${pc}.md`, '稼働中');
    write(`latest-order-poll-${pc}.modified`, capNow);
  }
  write('order-018.md', `## 指示 ${capId}\n期限 2026-12-15 18:00\n`);
  write('usage-018.md', usage(100) + '\n## 自動取得\n- 値の取得時刻: 2026-12-15 12:40 JST\n- extra / USD 100.05/100');
  write('usage-011.md', usage(32));
  const messages = [];
  const run = (...args) => runCli(['--act', '--fixture-dir', dir, '--pcs', '018,011,000', '--now', capNow, ...args], {
    config: { fallback: { '018': '011' }, hubOrder: ['000'] }, inbox: item => messages.push(item),
  });
  return { run, write, read, messages };
}

test('週間100%の018は配置1分後でもリセットが期限より後なら011へ振り替える', async t => {
  const { run, read, messages } = usageFixture(t);
  const result = await run();
  assert.equal(result.actions[0].type, 'reassign');
  assert.equal(result.actions[0].pc, '011');
  assert.match(read('order-011.md'), /担当PCが使用量上限（週間100%・リセット 2026-12-17 02:00 JST・追加枠 USD 100.05\/100）/);
  assert.equal((await run()).actions[0].type, 'wait-after-action');
  assert.deepEqual(messages, []);
});

test('週間98%または追加枠枯渇の振替候補を除外し次の生存PCへ', async t => {
  const { run, write } = usageFixture(t);
  write('usage-011.md', usage(98));
  assert.equal((await run('--dry-run')).actions[0].pc, '000');
  write('usage-011.md', usage(32) + '\n## 自動取得\n取得時刻: 2026-12-15 12:42 JST\n追加枠: USD 100/100');
  assert.equal((await run()).actions[0].pc, '000');
});

test('全候補が上限到達か心拍停止なら80%より前でもsummaryとinboxに1回だけ明示する', async t => {
  const { run, read, write, messages } = usageFixture(t);
  write('usage-011.md', usage(99));
  write('latest-order-poll-000.modified', '2026-12-15T09:00:00+09:00');
  await run('--dry-run');
  assert.equal(messages.length, 0);
  assert.equal((await run()).actions[0].type, 'takeover-request');
  await run();
  assert.equal(read('summary-000-append.md').split(capId).length, 2);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].kind, 'info');
  assert.equal(messages[0].dedupeKey, 'order-pickup-watch:noTarget:' + capId);
  assert.match(messages[0].text, /018 心拍あり・上限到達/);
  assert.match(messages[0].text, /011 心拍あり・上限到達/);
  assert.match(messages[0].text, /000 心拍停止・上限不明/);
  assert.match(messages[0].text, /次に金さんがすること：担当PCの復旧待ち/);
});

test('429・未取得・6時間超はunknown、担当は通常待機し候補は除外しない', async t => {
  const { run, write } = usageFixture(t);
  const now = Date.parse(capNow);
  const failed = usage(100) + '\n## 自動取得\n最終試行: 2026-12-15 12:45 JST（HTTP 429）\n値の取得時刻: 2026-12-15 12:30 JST\n週間枠: 100%';
  for (const text of [failed, usage(100).replace('週間枠:', '未取得 週間枠:'), usage(99, undefined, '2026-12-15 06:45')]) {
    const cap = await readUsageCap('018', { now, io: { read: async () => ({ text }) } });
    assert.deepEqual(cap, { capped: false, unknown: true });
    write('usage-018.md', text);
    assert.equal((await run()).counts.waiting, 1);
  }
  const io = { read() { throw new Error('HTTP 429'); } };
  assert.equal((await readUsageCap('011', { io, now })).unknown, true);
  write('usage-018.md', usage(100));
  write('usage-011.md', failed);
  assert.equal((await run()).actions[0].pc, '011');
});

test('リセットが期限より早いか、既に着手していれば即振替しない', async t => {
  const { run, write, messages } = usageFixture(t);
  write('usage-018.md', usage(100, '2026-12-15 17:59'));
  assert.equal((await run()).counts.waiting, 1);
  write('usage-018.md', usage(100));
  write('order-pickup-ack-018.json', JSON.stringify({ launched: [capId] }));
  assert.equal((await run()).counts.launched, 1);
  assert.deepEqual(messages, []);
});

test('古い週次値や別セクションの429を混ぜず、自動取得の最新値とextra_usageを使う', async () => {
  const text = usage(100) + '\n## Claude Code 使用量（自動取得）\n- 値の取得時刻: 2026-12-15 12:45 JST\n- 週間枠: 32%（リセット 2026-12-16 02:00 JST）\n### extra_usage\n- 使用額: 100.05\n- 上限: 100\n## 無関係なログ\nHTTP 429';
  const cap = await readUsageCap('018', { now: Date.parse(capNow), io: { read: async () => ({ text }) } });
  assert.equal(cap.weekly, 32);
  assert.equal(cap.resetAt, Date.parse('2026-12-16T02:00:00+09:00'));
  assert.deepEqual(cap.extra, { used: 100.05, limit: 100 });
  assert.equal(cap.capped, true);
});

test('旧形式の週間使用率とリセット日時、6時間ちょうどの取得は有効', async () => {
  const text = '- 取得時刻: 2026-12-15 06:46:00 JST\n- 週間使用率: 98%\n- リセット日時: 2026-12-17 02:00 JST\n- 理由: なし';
  const cap = await readUsageCap('018', { now: Date.parse(capNow), io: { read: async () => ({ text }) } });
  assert.equal(cap.weekly, 98);
  assert.equal(cap.capped, true);
  assert.equal(cap.resetAt, Date.parse('2026-12-17T02:00:00+09:00'));
});

test('既存タスクではWatchの後だけ000用監査を実行し、Ackは増やさない', () => {
  const script = fs.readFileSync(path.join(HERE, 'register-order-pickup-watch.ps1'), 'utf8');
  assert.match(script, /tools\\ledger-claim-audit\.mjs/);
  assert.match(script, /\$auditArguments = .*--hub-only --act --json/);
  assert.match(script, /\$action = @\(\s+New-ScheduledTaskAction .* -Argument \$arguments .*\s+if \(\$Mode -eq 'Watch'\) \{\s+New-ScheduledTaskAction .* -Argument \$auditArguments /);
  assert.equal(script.match(/Register-ScheduledTask /g).length, 1);
});

test('完了済み指示の再発行IDはdone送りでstate.actionsにundefined、counts.picked増', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const id = '20261212-0730-004-lahaina-beds24-apply';
  const args = ['--fixture-dir', dir, '--pcs', '004,011', '--now', '2026-12-12T12:16:00+09:00', '--act'];
  // done=[id] で起動
  fs.writeFileSync(path.join(dir, 'order-pickup-ack-011.json'), JSON.stringify({ pc: '011', done: [id], launched: [], executed: [] }));
  const result1 = await runCli(args);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'order-pickup-state.json'), 'utf8'));
  assert.equal(state.actions[id], undefined);
  // done=[] の別 dir で baseline
  const dirBase = copyFixture(); t.after(() => fs.rmSync(dirBase, { recursive: true, force: true }));
  const baseResult = await runCli(['--fixture-dir', dirBase, '--pcs', '004,011', '--now', '2026-12-12T12:16:00+09:00', '--act']);
  assert.equal(result1.counts.picked, baseResult.counts.picked + 1);
});

test('order-011.mdに同じ指示IDがあってもdone送りでstate.actionsはundefined', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const id = '20261212-0730-004-lahaina-beds24-apply';
  const dummy = '\n## 指示 ' + id + '\n指示ID: ' + id + '\n- 内容: 同じ指示\n';
  fs.appendFileSync(path.join(dir, 'order-011.md'), dummy, 'utf8');
  const args = ['--fixture-dir', dir, '--pcs', '004,011', '--now', '2026-12-12T12:16:00+09:00', '--act'];
  fs.writeFileSync(path.join(dir, 'order-pickup-ack-011.json'), JSON.stringify({ pc: '011', done: [id], launched: [], executed: [] }));
  await runCli(args);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'order-pickup-state.json'), 'utf8'));
  assert.equal(state.actions[id], undefined);
});

test('長いIDの途中一致でpickedが誤増しない', async t => {
  const dir = copyFixture(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = '20261212-0731-004-' + 'x'.repeat(50) + '-one';
  const b = '20261212-0731-004-' + 'x'.repeat(50) + '-two';
  const append = `\n## 指示 ${a}\n指示ID: ${a}\n- 内容: 甲\n` + `\n## 指示 ${b}\n指示ID: ${b}\n- 内容: 乙\n`;
  fs.appendFileSync(path.join(dir, 'order-004.md'), append, 'utf8');
  const args = ['--fixture-dir', dir, '--pcs', '004,011', '--now', '2026-12-12T12:16:00+09:00', '--act'];
  // done=[a.slice(0,60)] ではaの全体IDと一致しない
  fs.writeFileSync(path.join(dir, 'order-pickup-ack-011.json'), JSON.stringify({ pc: '011', done: [a.slice(0, 60)], launched: [], executed: [] }));
  const result1 = await runCli(args);
  const dirBase = copyFixture(); t.after(() => fs.rmSync(dirBase, { recursive: true, force: true }));
  fs.appendFileSync(path.join(dirBase, 'order-004.md'), append, 'utf8');
  const baseResult = await runCli(['--fixture-dir', dirBase, '--pcs', '004,011', '--now', '2026-12-12T12:16:00+09:00', '--act']);
  assert.equal(result1.counts.picked, baseResult.counts.picked);
});

const CHUNK_SIZE = 2_000_000;

async function readChunked(reply) {
  const io = await driveDeps({
    getOrderDriveToken: async () => 'proxy-token',
    findOrderDriveFile: async () => ({ id: 'large-file', modifiedTime: '2026-12-24T00:00:00Z' }),
    getLocalGoogleToken: async () => null,
    driveApi: async (_token, _url, options) => {
      if (!options) throw Object.assign(new Error('channel gws: HTTP 413 response_too_large'), { status: 413 });
      return reply(options.headers.Range);
    },
  });
  return (await io.read('order-011.md')).text;
}

test('Drive分割読み込みで日本語の途中に境界が来ても元の本文を返す', async () => {
  const text = 'a'.repeat(CHUNK_SIZE - 1) + '日本語';
  const bytes = Buffer.from(text);
  const result = await readChunked(range => {
    const start = Number(range.match(/bytes=(\d+)/)[1]);
    const part = bytes.subarray(start, start + CHUNK_SIZE);
    return new Response(part, { status: 206, headers: { 'Content-Range': `bytes ${start}-${start + part.length - 1}/${bytes.length}` } });
  });
  assert.equal(result, text);
});

test('Drive分割読み込みの2個目で例外・HTTPエラー・全体応答なら部分データを返さない', async () => {
  for (const status of [null, 500, 200]) {
    await assert.rejects(readChunked(range => {
      if (range === 'bytes=0-1999999') return new Response(Buffer.alloc(CHUNK_SIZE), { status: 206 });
      if (!status) throw new Error('network failure');
      return new Response('whole', { status });
    }), status ? new RegExp(`HTTP ${status}`) : /network failure/);
  }
});

test('Drive分割読み込みの先頭の200は全文、416は終端として扱う', async () => {
  assert.equal(await readChunked(() => new Response('全文')), '全文');
  const text = 'a'.repeat(CHUNK_SIZE);
  assert.equal(await readChunked(range => range === 'bytes=0-1999999'
    ? new Response(text, { status: 206 })
    : new Response(null, { status: 416 })), text);
});

test('Drive分割読み込みでContent-Rangeの総サイズに満たない場合は例外', async () => {
  await assert.rejects(readChunked(() => new Response('abc', {
    status: 206, headers: { 'Content-Range': 'bytes 0-2/4' },
  })), /Content-Range mismatch/);
});

test('Drive分割読み込みは20個目で終端を確認できた場合だけ全文を返す', async () => {
  const chunk = new ArrayBuffer(CHUNK_SIZE);
  for (const known of [false, true]) {
    let calls = 0;
    const result = readChunked(() => {
      const start = calls++ * CHUNK_SIZE;
      const headers = new Headers();
      if (known) headers.set('Content-Range', `bytes ${start}-${start + CHUNK_SIZE - 1}/40000000`);
      return { ok: true, status: 206, headers, arrayBuffer: async () => chunk };
    });
    if (known) assert.equal((await result).length, 20 * CHUNK_SIZE);
    else await assert.rejects(result, /20 chunks/);
    assert.equal(calls, 20);
  }
});

test('999は受領ファイル両方が未設置なら一覧のみ、summaryがあれば受領済み、設置後は振り替える', async t => {
  const f = deadlineFixture(t);
  const id = '20261217-0826-999-alpha';
  f.write('order-999.md', `## 指示 ${id}\n期限: 2026-12-17 12:00\n`);
  const run = () => runCli([...f.args.slice(0, -1), '999,011']);
  const result = await run();
  assert.deepEqual(result.actions.map(a => a.type), ['list-only']);
  assert.match(f.read('order-pickup-status.md'), /受領の記録が未設置（自動振り替え対象外）/);
  assert.equal(fs.existsSync(path.join(f.dir, 'summary-000-append.md')), false);
  assert.equal(fs.existsSync(path.join(f.dir, 'order-011.md')), false);
  f.write('summary-999.md', id);
  assert.equal((await run()).counts.picked, 1);
  f.write('summary-999.md', '');
  f.write('order-pickup-ack-999.json', '{}');
  assert.equal((await run()).actions[0].type, 'reassign');
  assert.match(f.read('order-011.md'), /999-alpha/);
});
