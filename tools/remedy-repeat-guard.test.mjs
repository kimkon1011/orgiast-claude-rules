import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseOrders } from './order-poll-standard.mjs';
import { remedySignature, findRepeats, checkNewOrder, nextRungs, placedAtFromId } from './remedy-repeat-guard.mjs';

const dir = fileURLToPath(new URL('./fixtures/remedy-repeat-20261215/', import.meta.url));
const files = fs.readdirSync(dir).filter(n => n.endsWith('.md')).sort().map(n => path.join(dir, n));
const entries = files.map(file => {
  const [order] = parseOrders(fs.readFileSync(file, 'utf8'));
  return { ...order, placedAt: placedAtFromId(order.id) };
});
const now = '2026-12-15T16:20:00+09:00';
const check = (existingEntries, order, opts) => checkNewOrder({ existingEntries, orderId: order.id, body: order.body, now, ...opts });

test('12月15日実例は初回のみ通り、7件目には前回6件と別の対策が出る', () => {
  assert.equal(entries.length, 7);
  assert.equal(entries[0].placedAt, Date.parse('2026-12-15T12:40:00+09:00'));
  for (const [i, order] of entries.entries()) {
    const prior = entries.slice(0, i);
    const { ok, repeat, message } = check(prior, order);
    assert.equal(ok, i === 0);
    if (!i) continue;
    assert.equal(repeat.kind, 'unlock-request');
    assert.equal(repeat.target, '014');
    assert.equal(repeat.count, i + 1);
    assert.equal(repeat.firstId, entries[0].id);
    assert.deepEqual(repeat.priorIds, prior.map(e => e.id));
    for (const e of prior) assert.ok(message.includes(e.id));
    assert.deepEqual(repeat.nextRungs.map(r => r.kind), ['reprioritize', 'kill-session', 'restart-poller']);
    assert.ok(repeat.nextRungs.every(r => message.includes(r.description)));
  }
});

test('グロボへの切替は通り、二度目の直接介入は止まる。別PCの解除は通る', () => {
  const direct = { id: '20261215-1300-000-direct', body: 'グロボに014のマシンでポーラーを再起動してもらう' };
  assert.ok(check(entries, direct).ok);
  const again = check([...entries, direct], { ...direct, id: direct.id + '-again' });
  assert.equal(again.repeat.kind, 'grobo-direct');
  assert.ok(check(entries, { id: '20261215-1615-000-unlock-018', body: '018 のロック解除' }).ok);
});

test('依頼節で先に出た対策を採用し、対象番号は宛先と長い数字を除く', () => {
  const body = '背景：ロック解除 000 1014\n- 依頼：018 の処理の終了、014の再起動';
  assert.deepEqual(remedySignature('20261215-1320-000-unlock-014-repush5', body),
    { recipient: '000', targets: ['014', '018'], kind: 'kill-session', isRepushId: true });
  assert.equal(remedySignature('20261215-1320-000-again', 'ロック解除\n### 依頼内容\n014の再起動').kind, 'restart-poller');
  assert.ok(remedySignature('20261215-1320-000-retry', '').isRepushId);
  assert.deepEqual(nextRungs('unlock-request', ['reprioritize', 'kill-session']).map(r => r.kind),
    ['restart-poller', 'grobo-direct', 'reassign']);
});

test('24時間外・未来・解消時刻以前を除き、解消後に改めて数える', () => {
  assert.ok(check(entries, { ...entries[1], id: '20261216-1700-000-unlock-014' }, { now: '2026-12-16T17:00:00+09:00' }).ok);
  assert.equal(findRepeats(entries, { now, windowHours: 1 }).length, 1);
  assert.equal(findRepeats(entries, { now: entries[0].placedAt }).length, 0);
  const resolved = [{ target: '014', kind: 'unlock-request', at: entries[4].placedAt }];
  assert.ok(check(entries.slice(0, 5), entries[5], { resolved }).ok);
  const repeats = findRepeats([...entries].reverse(), { now, resolved });
  assert.deepEqual(repeats.map(r => r.priorIds), [[entries[5].id]]);
});

test('inboundと対策に該当しない指示は数えない', () => {
  for (const body of ['014の集計', 'inbound-router 自動振り分け 014のロック解除']) {
    assert.deepEqual(findRepeats(entries.map((e, i) => ({ ...e, id: 'work-' + i, body })), { now }), []);
  }
  assert.ok(check(entries, { id: '20261215-1500-000-inbound-014', body: '014のロック解除' }).ok);
});

test('機械による再発行文の見出しは findRepeats で検出されない', () => {
  const body = `## 再発行指示 X-r1（order-pickup-watch・元ID X）\n何かの処理`;
  const entries2 = entries.map((e, i) => ({ ...e, id: 'work-' + i, body }));
  assert.deepEqual(findRepeats(entries2, { now }), []);
});

test('人手の再依頼（IDに -retry、本文に再発行、対象PC同じ）は従来どおり検出', () => {
  const base = { id: '20261215-1300-000-unlock-014', body: '014のロック解除' };
  const retry = { id: '20261215-1310-000-unlock-014-retry', body: '再発行：014のロック解除' };
  const entries2 = [base, retry];
  const repeats = findRepeats(entries2, { now: '2026-12-15T14:00:00+09:00' });
  assert.equal(repeats.length, 1);
  assert.equal(repeats[0].id, retry.id);
  assert.equal(repeats[0].target, '014');
  assert.equal(repeats[0].kind, 'unlock-request');
});

test('CLIのcheck・scan・resolveは状態を共有し、MarkdownとJSONで同じ6件を出す', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./remedy-repeat-guard.mjs', import.meta.url)), ...args],
    { encoding: 'utf8', env: { ...process.env, REMEDY_REPEAT_STATE_DIR: tmp } });
  const args = ['check', '--order-file', files[0], '--body-file', files[1], '--now', now];
  const blocked = run(...args);
  assert.equal(blocked.status, 2, blocked.stderr);
  assert.match(blocked.stdout, /同じ対策.*2 回目/);
  const out = path.join(tmp, 'result.md');
  const scan = run('scan', '--dir', path.join(dir, '..', 'remedy-repeat-20261215-orderdir'), '--now', now, '--out', out, '--json');
  assert.equal(scan.status, 1, scan.stderr);
  assert.equal(JSON.parse(scan.stdout).length, 6);
  assert.equal(fs.readFileSync(out, 'utf8').match(/^\| 2026/gm).length, 6);
  for (const target of ['014', '018']) {
    assert.equal(run('resolve', '--target', target, '--kind', 'unlock-request', '--evidence', '心拍再開').status, 0);
  }
  const file = path.join(tmp, 'remedy-repeat-resolved.json');
  const records = JSON.parse(fs.readFileSync(file));
  assert.deepEqual(records.map(r => r.target), ['014', '018']);
  records[0].at = '2026-12-15T12:45:00+09:00';
  fs.writeFileSync(file, JSON.stringify(records));
  assert.equal(run(...args).status, 0);
});

test('宛先を変えても共通の対象だけを検出し、試した対策は候補から外す', () => {
  const orders = [...entries.slice(0, 1),
    { id: '20261215-1300-008-priority', body: '014を後回し' },
    { id: '20261215-1310-008-unlock', body: '018 と 014 のロック解除' }];
  const repeats = findRepeats(orders, { now });
  assert.deepEqual(repeats.map(r => r.target), ['014']);
  assert.deepEqual(repeats[0].nextRungs.map(r => r.kind), ['kill-session', 'restart-poller', 'grobo-direct']);
});
