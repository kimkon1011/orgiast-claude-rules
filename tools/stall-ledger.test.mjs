import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildHandoffMarkdown, chooseHandoffTarget, collectGbReportEntries, handoffSession, ledgerSummary, normalizeLedgerEntry, parseStallSummary, renderAllMarkdown, stallSummaryStep, writeStallLedger } from './stall-ledger.mjs';

const NOW = Date.parse('2026-11-25T03:00:00Z');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'stall-ledger-'));

test('台帳を書き、24h期日と打ち切りを集計する', t => {
  const home = temp(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const result = writeStallLedger({ home, hostname: '000KimPC', now: NOW, entries: [
    { title: '期限', sessionId: 'a', due: NOW + 3_600_000, type: '期限切れ' },
    { title: '停止', sessionId: 'b', type: '打ち切り' },
  ] });
  assert.deepEqual(result.summary, { total: 2, due24h: 1, cutOff: 1, handedOff: 0 });
  assert.deepEqual(JSON.parse(fs.readFileSync(result.file)).summary, result.summary);
});

test('beacon の既存 steps に件数を載せ、受信側で復元する', () => {
  const step = stallSummaryStep({ total: 5, due24h: 2, cutOff: 1 });
  assert.deepEqual(parseStallSummary([step]), { total: 5, due24h: 2, cutOff: 1, handedOff: 0 });
  assert.equal(step.status, 'fail');
});

test('ALL.md は未対応PCを未対応と明記し、嘘の0件を書かない', () => {
  const md = renderAllMarkdown([{ label: '004', hostname: '004PC', hasBeacon: false, stallLedger: null }], { hostname: '000KimPC', summary: { total: 1, due24h: 0, cutOff: 0, handedOff: 0 } }, NOW);
  assert.match(md, /004PC \| - \| - \| - \| - \| beacon 未対応/);
});

test('000 の gb-reports は7日以内かつDONEなしだけ拾う', t => {
  const root = temp(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of ['open', 'done', 'old']) fs.mkdirSync(path.join(root, name));
  fs.writeFileSync(path.join(root, 'done', 'DONE.txt'), 'done');
  fs.utimesSync(path.join(root, 'open'), new Date(NOW - 2 * 86_400_000), new Date(NOW - 2 * 86_400_000));
  fs.utimesSync(path.join(root, 'old'), new Date(NOW - 8 * 86_400_000), new Date(NOW - 8 * 86_400_000));
  assert.deepEqual(collectGbReportEntries({ reportsDir: root, now: NOW }).map(x => x.title), ['open']);
});

test('利用率が低く最近生きている許可PCを選ぶ', () => {
  const rows = [
    { label: '004-PC', hasBeacon: true, stale: false, pollAt: new Date(NOW - 1000).toISOString(), planFiveHourPct: 90 },
    { label: '011-PC', hasBeacon: true, stale: false, beaconAt: new Date(NOW - 2000).toISOString(), planFiveHourPct: 20, planSevenDayPct: 30 },
    { label: '014-PC', hasBeacon: true, stale: false, beaconAt: new Date(NOW - 1000).toISOString() },
  ];
  assert.equal(chooseHandoffTarget(rows, { selfHostname: '000KimPC', now: NOW })?.label, '011-PC');
});

test('引き継ぎ本文は秘密をマスクし、directive を1回呼ぶ', t => {
  const home = temp(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const record = { title: '案件', sessionId: 'sid', hostname: '000KimPC', cwd: 'C:\\work', firstUserText: 'token=secret-value-1234567890', lastAssistantText: '停止' };
  assert.doesNotMatch(buildHandoffMarkdown(record), /secret-value/);
  const calls = [];
  const result = handoffSession({ home, repo: home, now: NOW, record, fleetRows: [{ label: '011-PC', hasBeacon: true, beaconAt: new Date(NOW).toISOString(), planFiveHourPct: 10, planSevenDayPct: 10 }], directiveSender: (...args) => { calls.push(args); return { id: 'd1' }; } });
  assert.equal(result.handedOff, true); assert.equal(calls.length, 1); assert.ok(calls[0][0].includes('--push'));
  assert.match(fs.readFileSync(result.file, 'utf8'), /cwd: C:\\work/);
});

test('24時間以内の同一件は再送しない', () => {
  const result = handoffSession({ now: NOW, record: { sessionId: 'sid', handedOffAt: new Date(NOW - 1000).toISOString() }, fleetRows: [], directiveSender: () => assert.fail() });
  assert.equal(result.reason, '24h-dedupe');
});

test('非event・不明の移管では008/014を除き、残るPCの利用率で分散する', () => {
  const rows = ['008', '014', '011', '004'].map((pc, i) => ({
    label: `${pc}-PC`, hasBeacon: true, beaconAt: new Date(NOW).toISOString(),
    planFiveHourPct: i * 10, planSevenDayPct: i * 10,
  }));
  assert.equal(chooseHandoffTarget(rows, { now: NOW })?.label, '011-PC');
  rows[2].planFiveHourPct = 80;
  assert.equal(chooseHandoffTarget(rows, { now: NOW, category: 'other' })?.label, '004-PC');
  for (const category of ['event-sales', 'event-production']) {
    assert.equal(chooseHandoffTarget(rows, { now: NOW, category })?.label, '008-PC');
  }
});

test('移管は元依頼のevent判定と明示categoryを引き継ぐ', t => {
  const home = temp(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const fleetRows = ['008', '011'].map((pc, i) => ({ label: `${pc}-PC`, hasBeacon: true,
    beaconAt: new Date(NOW).toISOString(), planFiveHourPct: i * 10, planSevenDayPct: i * 10 }));
  const record = { title: '作業', sessionId: 'scope', hostname: '000KimPC', firstUserText: '展示会の営業' };
  const run = value => handoffSession({ home, repo: home, now: NOW, record: value,
    fleetRows, directiveSender: () => ({ id: 'scope' }) });
  assert.equal(run(record).target, '008-PC');
  assert.equal(run({ ...record, category: 'other' }).target, '011-PC');
  const normalized = normalizeLedgerEntry({ ...record, category: '', title: '展示会' }, NOW);
  assert.equal(normalized.category, 'other');
  assert.equal(run(normalized).target, '011-PC');
});
