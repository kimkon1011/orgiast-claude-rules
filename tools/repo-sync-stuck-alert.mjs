#!/usr/bin/env node
// repo-sync-stuck-alert.mjs — nightly-repo の main 同期停止（rescue 張り付き）を早期通知
// bootstrap の DIRTY_WORKTREE_SKIP 直後に best-effort で呼ばれる。
// スタンドアロン実行可能（--dry-run で通知せず判定結果を JSON で出力）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scan as stallScan } from './stall-scan.mjs';
import { notifyKim as realNotifyKim } from './notify-kim.mjs';
import { isEntry } from './is-entry.mjs';
import { isKimDelivered } from './lib/kim-delivery.mjs';

/** 検出行の evidence から「停止開始時刻」文字列を抽出 */
export function getStoppedKey(detected) {
  if (!detected?.length) return null;
  const match = String(detected[0].evidence || '').match(/停止開始=(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/);
  if (!match) return null;
  return match[1];
}

/** stall-scan を再利用して repo_sync_stuck を検出。state 保存は行わない。 */
export async function detectStuck({ home, now, repoSyncStuckHours = 6 } = {}) {
  const result = await stallScan({
    home: home ?? (process.env.ORGIAST_HOME || os.homedir()),
    now: now ?? Date.now(),
    save: false,
    repoSyncStuckHours,
    expectations: [],
    taskQuery: async () => [],
    probe: async () => ({ listening: true }),
  });
  const detected = result.rows.filter(r => r.kind === 'repo_sync_stuck');
  return { detected, stoppedKey: getStoppedKey(detected), rows: result.rows };
}

/** 通知済み状態ファイルを読む。無ければ空。 */
export function readState(stateFile) {
  try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); }
  catch { return { notifiedAt: {} }; }
}

/** 通知済み状態ファイルを安全に書き込む（tmp→rename）。 */
export function writeState(stateFile, state) {
  const dir = path.dirname(stateFile);
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  const tmp = stateFile + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, stateFile);
}

/** kim-inbox へ送るやさしい日本語の通知文。英語コード・コマンドは含まない。 */
export function buildAlertText(hostname) {
  return `パソコンの作業フォルダが6時間以上、最新の状態に更新されていません。保存されていない変更が残っているためです。（${hostname}）`;
}

export async function main(args = process.argv.slice(2), {
  notifyKim = realNotifyKim,
  stateFile = null,
  home = null,
  now = null,
} = {}) {
  const dryRun = args.includes('--dry-run');
  const resolvedHome = home || process.env.ORGIAST_HOME || os.homedir();
  const resolvedNow = now ?? Date.now();
  const stateFilePath = stateFile || path.join(resolvedHome, '.claude', 'state', 'repo-sync-stuck-alert.json');

  try {
    const { detected, stoppedKey } = await detectStuck({ home: resolvedHome, now: resolvedNow });

    if (detected.length === 0 || !stoppedKey) {
      if (dryRun) console.log(JSON.stringify({ alerted: false, reason: 'no_repo_sync_stuck', stoppedKey }));
      return 0;
    }

    const state = readState(stateFilePath);
    if (state.notifiedAt?.[stoppedKey]) {
      if (dryRun) console.log(JSON.stringify({ alerted: false, reason: 'already_notified', stoppedKey }));
      return 0;
    }

    const alertText = buildAlertText(os.hostname());

    if (dryRun) {
      console.log(JSON.stringify({ alerted: false, reason: 'dry_run', stoppedKey, message: alertText }));
      return 0;
    }

    const delivery = await notifyKim(alertText, { kind: 'info', source: 'repo-sync-stuck-alert' });
    if (isKimDelivered(delivery, { extra: ['webhook'] })) {
      // 通知成功→状態ファイルに追記（同じ張り付きでは再通知しない）
      const stateData = readState(stateFilePath);
      stateData.notifiedAt = stateData.notifiedAt || {};
      stateData.notifiedAt[stoppedKey] = Date.now();
      writeState(stateFilePath, stateData);
    } else {
      console.error('[repo-sync-stuck-alert] 通知が届きませんでした: ' + JSON.stringify(delivery));
    }
  } catch (e) {
    // 例外時も exit 0。エラー内容は stderr に1行
    console.error('[repo-sync-stuck-alert] ' + (e.message || String(e)));
  }
  return 0;
}

if (isEntry(import.meta.url)) process.exitCode = await main();