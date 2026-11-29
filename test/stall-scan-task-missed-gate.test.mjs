import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scan } from '../tools/stall-scan.mjs';
import { writeJson } from '../tools/lib/stuck-dialog-state.mjs';

/**
 * stall-scan.mjs の task_missed 判定を検証する。
 *
 * 不具合: 最終実行が周期の2倍より古いだけで警告していたため、
 * 稼働時間帯が限られたタスク（例: 08:00〜21:30 だけ動作）が
 * 夜間に必ず誤検知されていた。
 *
 * 修正: 次回実行予定が未来にあるときは「最終実行の古さ」だけで
 * 警告しない（本当の停止は overdueNext で検出される）。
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

// ケース1: 回帰ガード — 次回が未来なら最終実行が古くても警告しない
test('回帰ガード: 稼働時間帯限定タスクの誤検知を防止する', async t => {
  const { options } = fixture(t);
  // OrgiastExternalWaiting: 最終実行が10時間前, 次回実行が45分後, 周期60分
  const task = {
    taskName: 'OrgiastExternalWaiting',
    state: 'Ready',
    cycleMinutes: 60,
    status: 0,
    t: new Date(now - 10 * HOUR).toISOString(),
    nextRunTime: new Date(now + 45 * 60000).toISOString(),
    neverRun: false,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.equal(result.rows.filter(r => r.kind === 'task_missed').length, 0,
    '次回実行が45分後なら task_missed が出ない');
});

// ケース2: 本当の停止 — 次回予定を過ぎている
test('本当の停止: 次回実行予定を過ぎているタスクは警告を出す', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastExternalWaiting',
    state: 'Ready',
    cycleMinutes: 60,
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

// ケース3: Disabled → 従来どおり警告
test('Disabled タスクは従来どおり警告を出す', async t => {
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

// ケース4: 一度も実行されておらず次回も未来 → futureFirst で警告しない
test('neverRun で次回が未来なら警告しない（futureFirst）', async t => {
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

// ケース5: 一度も実行されておらず次回予定が無い＋cycleあり → 警告
test('neverRun で次回が無効なら警告を出す', async t => {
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
    'neverRun で次回予定が無ければ warning が出ること');
});

// ケース6: 次回実行予定が現在時刻より少しだけ過去（overdueNext 未満）で
//          最終実行が周期以内 → 警告しない（正常）
test('次回が少し過去でも最終実行が周期以内なら警告しない', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastExternalWaiting',
    state: 'Ready',
    cycleMinutes: 60,
    status: 0,
    t: new Date(now - 30 * 60000).toISOString(), // 30分前
    nextRunTime: new Date(now - 1 * 60000).toISOString(), // 1分前（overdueNext<10分なのでまだ猶予）
    neverRun: false,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.equal(result.rows.filter(r => r.kind === 'task_missed').length, 0,
    '最終実行が30分前（周期以内）なら警告しない');
});

// ケース7: 次回が無効（0001年）の場合でも、最終実行が古ければ警告
test('次回実行予定が無効なら最終実行の古さで警告を出す', async t => {
  const { options } = fixture(t);
  const task = {
    taskName: 'OrgiastExternalWaiting',
    state: 'Ready',
    cycleMinutes: 60,
    status: 0,
    t: new Date(now - 10 * HOUR).toISOString(), // 10時間前
    nextRunTime: '0001-01-01T00:00:00Z', // 無効
    neverRun: false,
    running: false,
  };
  const result = await scan({ ...options, taskQuery: () => [task] });
  assert.ok(result.rows.some(r => r.kind === 'task_missed'),
    '次回が無効で最終実行が古ければ task_missed が出ること');
});