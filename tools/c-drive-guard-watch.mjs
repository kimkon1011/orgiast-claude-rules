#!/usr/bin/env node
// C-Drive-Guard の見張り（10分ごと・履歴が30分以上止まっていたら起動し直す）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { readHistory, register, realEffect } from './c-drive-guard.mjs';

const HOUR = 3600000;
const MINUTE = 60000;
const scriptFile = fileURLToPath(import.meta.url);

export function readWatchState(stateFile) {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return {};
  }
}

export function writeWatchState(stateFile, state) {
  const tmp = stateFile + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, stateFile);
}

function defaultSchtasks() {
  return (exe, args, opts) => {
    realEffect('schtasks');
    return execFileSync(exe, args, { encoding: 'utf8', windowsHide: true, timeout: 15000, ...opts });
  };
}

// 通知は種類ごとに6時間に1回。送れたときだけ時刻を進める。
// register(body, directory) に保存先を渡すため、notify には必ず dir を渡す。
function notifyThrottled(state, kind, now, notify, body, dir) {
  const key = 'notified-' + kind;
  const last = state[key] || 0;
  if (now - last < 6 * HOUR) return false;
  let ok = false;
  try { ok = Boolean(notify(body, dir)); } catch { ok = false; }
  if (ok) state[key] = now;
  return ok;
}

function queryTask(schtasks) {
  try {
    const out = schtasks('schtasks.exe', ['/Query', '/TN', 'OrgiastCDriveGuard', '/XML'],
      { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    // 無効判定はタスク本体の <Settings>...</Settings> の中だけを見る
    // （トリガー内の <Enabled>false</Enabled> で誤判定しない）。
    const settings = /<Settings>([\s\S]*?)<\/Settings>/.exec(String(out));
    const enabled = !(settings && /<Enabled>false<\/Enabled>/.test(settings[1]));
    return { exists: true, enabled };
  } catch {
    return { exists: false, enabled: false };
  }
}

export function runWatch({ home = os.homedir(), now = Date.now(), dryRun = false, deps = {} } = {}) {
  const dir = path.join(home, '.claude', 'c-drive-guard');
  const historyFile = path.join(dir, 'history.jsonl');
  const watchStateFile = path.join(dir, 'watch-state.json');
  const schtasks = deps.schtasks || defaultSchtasks();
  const notify = deps.notify || register;

  const history = readHistory(historyFile);
  const lastRecord = history[history.length - 1];
  const age = lastRecord ? now - lastRecord.time : Infinity;
  const state = readWatchState(watchStateFile);
  const lastRun = state.lastRun || 0;

  // どの経路で終わっても自分の状態（lastRun）を try/catch 付きで書く
  const persist = () => {
    try { writeWatchState(watchStateFile, { ...state, lastRun: now }); } catch { /* ignore */ }
  };

  if (dryRun) {
    return { dryRun: true, lastRecordAge: age, needsRestart: age > 30 * MINUTE };
  }

  if (age <= 30 * MINUTE) {
    persist();
    return { ok: true, age };
  }

  // 休止明け（自分の前回実行も30分以上前、または初回）は起動し直しだけして通知しない
  const isStandby = lastRun === 0 || now - lastRun > 30 * MINUTE;

  const task = queryTask(schtasks);

  if (!task.exists) {
    const guardScript = path.resolve(path.dirname(scriptFile), 'c-drive-guard.mjs');
    const body = `【C-Drive-Guard Watch】タスク OrgiastCDriveGuard が登録されていません。Claude が node ${guardScript} --install で登録し直します（金さんの操作は不要）。`;
    const notified = notifyThrottled(state, 'missing', now, notify, body, dir);
    persist();
    return { ok: false, reason: 'missing', age, notified };
  }

  if (!task.enabled) {
    const body = '【C-Drive-Guard Watch】タスク OrgiastCDriveGuard が無効になっているため、起動し直していません。意図した停止でなければ Claude が有効に戻します（金さんの操作は不要）。';
    const notified = notifyThrottled(state, 'disabled', now, notify, body, dir);
    persist();
    return { ok: false, reason: 'disabled', age, notified };
  }

  try {
    schtasks('schtasks.exe', ['/End', '/TN', 'OrgiastCDriveGuard'],
      { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  } catch {
    // /End は失敗しても無視
  }

  let started = true;
  try {
    schtasks('schtasks.exe', ['/Run', '/TN', 'OrgiastCDriveGuard'],
      { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  } catch (e) {
    started = false;
    if (!isStandby) {
      const body = `【C-Drive-Guard Watch】OrgiastCDriveGuard の起動に失敗しました: ${e.message}`;
      const notified = notifyThrottled(state, 'start-failed', now, notify, body, dir);
      persist();
      return { ok: false, reason: 'start-failed', age, notified };
    }
  }

  const notified = isStandby ? false
    : notifyThrottled(state, 'restarted', now, notify,
      '【C-Drive-Guard Watch】履歴が30分以上更新されていなかったため、OrgiastCDriveGuard を起動し直しました。', dir);

  persist();
  return { ok: true, restarted: started, age, isStandby, notified };
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) console.log(JSON.stringify(runWatch({ dryRun: true })));
  else console.log(JSON.stringify(runWatch()));
}