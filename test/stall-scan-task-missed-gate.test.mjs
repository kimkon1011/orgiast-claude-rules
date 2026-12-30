import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scan } from '../tools/stall-scan.mjs';
import { writeJson } from '../tools/lib/stuck-dialog-state.mjs';

/**
 * stall-scan.mjs の task_missed 判定のうち staleLast（最終実行の古さ）の
 * 抑制条件を検証する。
 *
 * 不具合: 前回修正（stall-scan: 次回実行が未来なら最終実行の古さだけで
 * 未実行と誤報しない）は抑制が広すぎた。毎時タスクでも Windows は
 * 次回実行予定を次の枠へ進め続けるため、本当に起動できていないタスクを
 * 取りこぼしていた。
 *
 * 修正: 時間帯限定タスク（windowMinutes < 1440）だけ稼働時間外の
 * 最終実行古さを無視する。通常の24時間タスクは次回が未来でも
 * 最終実行が古ければ警告する。
 */

const now = Date.parse('2026-11-24T01:00:00Z');
const HOUR = 3600000;

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'stall-missed-gate-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const put = (file, data) => {
    const dir = path.dirname(path.join(home, '.claude', file));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    writeJson(path.join(home, '.claude', file), data);
  };
  put('stall-scan-servers.json', { servers: [] });
  put('heartbeat/stuck-dialog-watch.json', { ok: true, finishedAt: new Date(now).toISOString() });
  return { home, put, options: { home, now, platform: 'win32', label: 'test', expectations: [], taskQuery: () => [] } };
}

// ケース1: 時間帯限定タスク・稼働時間外 → 警告しない
test('time-windowed task outside operating hours is not reported as missed', async t => {
  const { options } = fixture(t);
  // 08:00〜21:30 だけ動くタスク（windowMinutes=810）、夜間1時で最終実行10時間前・次回45分後
  const task = {
    taskName: 'OrgiastExternalWaiting',
    state: 'Ready',
    cycleMinutes: 60,
    windowMinutes: 810,
    status: 0,
    t: new Date(now - 10 * HOUR).toISOString(),
    nextRunTime: new Date(now + 45 * 60000).toISOString(),
    neverRun: false,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.equal(result.rows.filter(r => r.kind === 'task_missed').length, 0,
    '時間帯限定タスクは稼働時間外なら警告しない');
});

// ケース2: 通常タスク（windowMinutes なし）で最終実行が古い → 警告する
test('24h-task with old last run is reported even when next run is ahead', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastLoginHealth',
    state: 'Ready',
    cycleMinutes: 60,
    status: 0,
    t: new Date(now - 10 * HOUR).toISOString(),
    nextRunTime: new Date(now + 45 * 60000).toISOString(),
    neverRun: false,
    running: false,
    // windowMinutes なし（24時間タスク）
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.ok(result.rows.some(r => r.kind === 'task_missed'),
    'windowMinutes がない24時間タスクは最終実行が古ければ警告する');
});

// ケース3: 次回実行予定が既に過ぎている → 警告する
test('overdue next run is reported', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastExternalWaiting',
    state: 'Ready',
    cycleMinutes: 60,
    windowMinutes: 810,
    status: 0,
    t: new Date(now - 3 * HOUR).toISOString(),
    nextRunTime: new Date(now - 1 * HOUR).toISOString(), // 1時間前に実行予定だった
    neverRun: false,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.ok(result.rows.some(r => r.kind === 'task_missed'),
    '次回実行が1時間前（過ぎている）なら task_missed が出ること');
});

// ケース4: Disabled → 従来どおり警告
test('disabled task is reported', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastDeadlineWatch',
    state: 'Disabled',
    cycleMinutes: 60,
    status: 0,
    t: new Date(now - 2 * HOUR).toISOString(),
    nextRunTime: new Date(now + 1 * HOUR).toISOString(),
    neverRun: false,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.ok(result.rows.some(r => r.kind === 'task_missed'),
    'Disabled は次回が未来でも task_missed が出ること');
});

// ケース5: 一度も実行されておらず次回も未来 → futureFirst で警告しない
test('neverRun with future next run is not reported', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastNewTask',
    state: 'Ready',
    cycleMinutes: 60,
    status: 0,
    t: new Date(Date.UTC(1999, 0, 1)).toISOString(), // 実質 neverRun
    nextRunTime: new Date(now + 30 * 60000).toISOString(),
    neverRun: true,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.equal(result.rows.filter(r => r.kind === 'task_missed').length, 0,
    'neverRun で次回が未来なら警告しない');
});

// ケース6: 一度も実行されておらず次回予定が無い＋cycleあり → 警告
test('neverRun without valid next run is reported when cycle exists', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastNewTask',
    state: 'Ready',
    cycleMinutes: 60,
    status: 0,
    t: new Date(Date.UTC(1999, 0, 1)).toISOString(),
    nextRunTime: '0001-01-01T00:00:00Z', // 無効な日付（PowerShell の neverRun）
    neverRun: true,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.ok(result.rows.some(r => r.kind === 'task_missed'),
    'neverRun で次回予定が無ければ task_missed が出ること');
});

// ケース7: 周期以内（最終実行が cycle の2倍以内） → 警告しない
test('recent last run within double cycle is not reported', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastExternalWaiting',
    state: 'Ready',
    cycleMinutes: 60,
    windowMinutes: 810,
    status: 0,
    t: new Date(now - 30 * 60000).toISOString(), // 30分前（周期以内）
    nextRunTime: new Date(now - 1 * 60000).toISOString(), // 1分前
    neverRun: false,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.equal(result.rows.filter(r => r.kind === 'task_missed').length, 0,
    '最終実行が30分前（周期以内）なら警告しない');
});