import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildAppended, extractIds, verifyAppend } from './order-append.mjs';
import { normalizeToStandardBlocks, parseOrders } from './order-poll-standard.mjs';
import { parseOrderEntries, pickedEvidence, heartbeatFresh, classifyEntry, buildReissueBlock, renderStatus, lintChaseReport, runCli } from './order-pickup-watch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'order-pickup-watch');
const NOW = Date.parse('2026-12-12T12:16:00+09:00');
const CONFIG = { pickupMinutes: 30, takeoverMinutes: 120, staleMinutes: 45, backlogMinutes: 180, fallback: { '004': '011' }, lookbackHours: 72 };
const fixtureText = name => fs.readFileSync(path.join(FIXTURE, name), 'utf8');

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
  const child = spawnSync(process.execPath, [path.join(HERE, 'order-pickup-watch.mjs'), '--fixture-dir', dir, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00', '--act'], { encoding: 'utf8' });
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
  const output = execFileSync(process.execPath, [path.join(HERE, 'order-pickup-watch.mjs'), '--fixture-dir', FIXTURE, '--pcs', '004', '--now', '2026-12-12T12:16:00+09:00'], { encoding: 'utf8' });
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
