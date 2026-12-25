#!/usr/bin/env node
// repo-sync-stuck-alert.mjs — nightly-repo の main 同期停止（rescue 張り付き）を早期通知
// bootstrap のツリー別 mutex 内で --dirty / --synced を受け取る。
// スタンドアロン実行可能（--dry-run で通知せず判定結果を JSON で出力）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { redactAll } from './lib/redact.mjs';
import { statusPaths } from './dirty-worktree-guard.mjs';
import { resolveFleetLabel } from './lib/fleet-label.mjs';
import { buildPcIdentityIndex } from './fleet-pc-identity.mjs';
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
  const { scan: stallScan } = await import('./stall-scan.mjs');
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

const WAIT = 30 * 60_000;
const REPEAT = 6 * 3600_000;
const reasons = {
  conflict: '手元と上流の変更が競合したため、作業を残して同期を見送りました。',
  locked: '退避用の状態ファイルをロックできず、変更を残しました。',
  excluded: '秘密情報の候補として全件が退避対象から外れました。',
  throttled: '同じ変更の退避は再試行待ちです。',
  preserved: '変更が残っているため同期を見送りました。',
};

function pcLabel(home) {
  const label = resolveFleetLabel(home);
  try {
    const index = buildPcIdentityIndex(JSON.parse(fs.readFileSync(new URL('../fleet-pc-map.json', import.meta.url), 'utf8')));
    const pc = index.find(label) || index.find(os.hostname());
    return [pc?.mapped.hostname, label, os.hostname(), ...(pc?.names || [])]
      .find(name => /\d{3}/.test(name || '')) || label;
  } catch { return label; }
}

function dirtyNames(tree) {
  try {
    const status = execFileSync('git', ['-C', tree, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all'],
      { encoding: 'utf8', timeout: 15000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return statusPaths(status).slice(0, 10).map(name => redactAll(name).replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\S+@\S+/g, '[非表示]'));
  } catch { return []; }
}

export function buildAlertText(hostname, { since, lastSynced, reason, lag, names = [] } = {}) {
  return [
    `パソコンの作業フォルダの同期が${lag ? '2時間' : '30分'}以上止まっています（PC ${hostname}）。`,
    `停止開始　${since || '未確認'}`,
    // kim-inbox masks long hexadecimal strings as possible credentials.
    `最後に同期できたコミット　${lastSynced?.slice(0, 12) || '未確認'}`,
    reasons[reason] || reasons.preserved,
    '変更が残るパス（最大10件）', ...(names.length ? names : ['未確認']),
  ].join('\n');
}

async function deliverInfo(message, { home, ...options }) {
  const { addItem, spoolItem } = await import('./kim-inbox.mjs');
  const item = { ...options, text: message };
  try {
    const saved = await addItem(home, item, { lockWaitMs: 10_000 });
    return { delivered: saved.id ? 'session-inbox' : 'none' };
  } catch {
    return spoolItem(home, item);
  }
}

export async function main(args = process.argv.slice(2), { notifyKim, stateFile, home, now = Date.now() } = {}) {
  const [event, tree, root, file, detail] = args;
  const lag = event === '--lagging';
  const live = lag || event === '--dirty' || event === '--synced';
  const dryRun = args.includes('--dry-run');
  home ||= (live && root) || process.env.ORGIAST_HOME || os.homedir();
  stateFile ||= (live && file) || path.join(home, '.claude', 'state', 'repo-sync-stuck-alert.json');
  try {
    // Only the last verified sync survives recovery. Never use a rescue HEAD as a successful sync.
    if (event === '--synced') {
      if (!dryRun) writeState(stateFile, { lastSynced: detail });
      return 0;
    }
    const state = readState(stateFile);
    let started = state.started ?? now;
    let reason = detail;
    if (!live) {
      // Compatibility with installed bootstraps that only supply the log.
      const { stoppedKey, detected } = await detectStuck({ home, now, repoSyncStuckHours: 0.5 });
      if (!stoppedKey) {
        if (dryRun) console.log(JSON.stringify({ alerted: false, reason: 'no_repo_sync_stuck' }));
        return 0;
      }
      started = Date.parse(stoppedKey.replace(' ', 'T'));
      state.lastSynced = detected[0].lastSynced;
      reason = 'preserved';
    }
    const since = new Date(started).toLocaleString('sv-SE');
    if (live && state.started == null && !dryRun) {
      state.started = started;
      writeState(stateFile, state);
    }
    const key = live ? String(started) : since;
    const previous = state.notifiedAt?.[key];
    if (now - started < (lag ? 2 * 3600_000 : WAIT) || (previous != null && (lag || now - previous < REPEAT))) return 0;
    if (live && !state.lastSynced && path.resolve(tree) === path.resolve(home, '.claude', 'nightly-repo')) {
      // First run after an upgrade may predate the per-tree success checkpoint.
      const history = await detectStuck({ home, now, repoSyncStuckHours: 0 }).catch(() => null);
      state.lastSynced = history?.detected[0]?.lastSynced;
    }
    const message = buildAlertText(pcLabel(home), {
      since, reason, lag, lastSynced: state.lastSynced,
      names: dirtyNames(live ? tree : path.join(home, '.claude', 'nightly-repo')),
    });
    if (dryRun) {
      console.log(JSON.stringify({ alerted: false, reason: 'dry_run', stoppedKey: since, message }));
      return 0;
    }
    notifyKim ||= deliverInfo;
    const result = await notifyKim(message, {
      home, kind: 'info', priority: 'high', source: 'repo-sync-stuck-alert', forceKind: true,
      dedupeKey: `repo-sync:${os.hostname()}:${started}:${previous ?? 0}`,
    });
    if (!isKimDelivered(result)) throw new Error('kim-inbox delivery failed');
    state.notifiedAt = { [key]: now };
    writeState(stateFile, state);
    return 0;
  } catch (error) {
    console.error('[repo-sync-stuck-alert]', error.code || 'alert failed');
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await main();
