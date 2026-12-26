#!/usr/bin/env node
/**
 * 週間リセット前 30 時間以内の見張り（claude-pace-reset-guard）。
 * 各アカウントの全PCの実測使用量行を集め、配分が実際に入っているか判定する。
 * 問題があれば kim-inbox に積む。社外送信・支払い・削除はしない。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { loadPaceConfig, normalizePaceHost, defaultConfigPath, paceLedgerPath, DEFAULT_TARGET_LANDING, WINDOW_MS } from './claude-pace.mjs';
import { getDriveToken } from './lib/drive-auth.mjs';
import { findByTitle, downloadFileContent, listFiles } from './lib/drive-files.mjs';
import { FOLDERS } from './hub-push.mjs';

export const RESULT_DIR = '.claude/pace-reset-guard';

function hasLanded(row, landedPct = DEFAULT_TARGET_LANDING - 2) {
  return Number.isFinite(row?.sevenDayPct) && row.sevenDayPct >= landedPct;
}

export function parseArgs(argv) {
  const opts = {
    dryRun: false,
    json: false,
    now: null,
    account: null,
    summaryFile: null,
    home: process.env.ORGIAST_HOME || os.homedir(),
    configPath: defaultConfigPath(),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--now') opts.now = argv[++i];
    else if (a === '--account') opts.account = argv[++i];
    else if (a === '--summary-file') opts.summaryFile = argv[++i];
    else if (a === '--home') opts.home = argv[++i];
    else if (a === '--config') opts.configPath = argv[++i];
  }
  return opts;
}

/**
 * 全行の host を normalizePaceHost で PC 番号に寄せ、PC ごとに ts 昇順でまとめる。
 * @param {Array} rows
 * @returns {Record<string, Array>}
 */
export function normalizeAccountRows(rows) {
  const byPc = Object.create(null);
  const seen = new Set();
  for (const row of rows) {
    const pc = normalizePaceHost(row.host || '');
    const ts = Date.parse(row.ts);
    const key = `${pc}:${ts}`;
    if (!pc || !Number.isFinite(ts) || seen.has(key)) continue;
    seen.add(key);
    if (!byPc[pc]) byPc[pc] = [];
    byPc[pc].push(row);
  }
  for (const pc of Object.keys(byPc)) {
    byPc[pc].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  }
  return byPc;
}

/**
 * アカウント内の全行からリセット時刻を決める。
 * 各PCの最新の測定から最も近い未来のリセット時刻を採用。全て過去なら最後の値に 7 日単位で足して未来にする。
 * @param {Array} rows アカウントの全行
 * @param {number} nowMs
 * @returns {{ resetAt: string, resetAtMs: number, estimated: boolean } | null}
 */
export function determineResetWindows(rows, nowMs, byPc = normalizeAccountRows(rows)) {
  const resets = Object.values(byPc)
    .map(history => history.findLast(r => Date.parse(r.ts) <= nowMs && Number.isFinite(Date.parse(r.sevenDayResetsAt))))
    .filter(Boolean).map(r => Date.parse(r.sevenDayResetsAt));
  if (!resets.length) return null;
  const future = resets.filter(ts => ts > nowMs);
  const latest = future.length ? Math.min(...future) : Math.max(...resets);
  let resetAtMs = latest;
  let estimated = false;

  if (resetAtMs <= nowMs) {
    // 全て過去 → 7日単位で未来に投影
    const cycles = Math.ceil((nowMs - resetAtMs + 1) / WINDOW_MS);
    resetAtMs = resetAtMs + cycles * WINDOW_MS;
    estimated = true;
  }

  return { resetAt: new Date(resetAtMs).toISOString(), resetAtMs, estimated };
}

/**
 * 1台のPCの状態を評価する。窓外なら空配列を返す。
 * @param {Array} rows PCの全行（ts 昇順）
 * @param {number} nowMs
 * @param {{ staleHours?: number, landedPct?: number, windowStart?: number, windowEnd?: number }} opts
 * @returns {Array<{ type: string, detail: string, pc: string|null }>}
 */
export function assessPc(rows, nowMs, { staleHours = 2, landedPct, windowStart, windowEnd } = {}) {
  const alarms = [];
  if (windowStart != null && windowEnd != null) {
    if (nowMs < windowStart || nowMs > windowEnd) return alarms; // 窓外
  }

  const sorted = rows.filter(r => Date.parse(r.ts) <= nowMs).sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
  const latest = sorted[0];
  if (!latest) {
    alarms.push({ type: 'STALE', detail: 'データなし', pc: null });
    return alarms;
  }

  const pc = normalizePaceHost(latest.host);
  const latestTs = Date.parse(latest.ts);

  // STALE: 最新行が staleHours より古い
  if (!Number.isFinite(latestTs) || nowMs - latestTs > staleHours * 3600_000) {
    const ago = Number.isFinite(latestTs) ? `${Math.round((nowMs - latestTs) / 3600_000)}時間前` : '不明';
    alarms.push({ type: 'STALE', detail: `台帳の更新が停止（${ago}）`, pc });
  }

  // UNMEASURABLE: 直近3行連続で status=unmeasurable
  const recentUnmeasurable = sorted.slice(0, 3).filter(r => r.status === 'unmeasurable');
  if (recentUnmeasurable.length >= 3) {
    alarms.push({ type: 'UNMEASURABLE', detail: '3回連続で測定できません', pc });
  }

  if (hasLanded(latest, landedPct)) return alarms;

  // NOT_LAUNCHING: 直近2行連続で behind/final-push なのに launch=false
  const behindNoLaunch = sorted.slice(0, 2).filter(r =>
    (r.status === 'behind' || r.status === 'final-push') && r.launch === false
  );
  if (behindNoLaunch.length >= 2) {
    const reasons = behindNoLaunch.map(r => (r.reasons || []).join(',')).filter(Boolean).join('; ');
    alarms.push({ type: 'NOT_LAUNCHING', detail: `目標未達のまま2回連続で起動なし。理由 ${reasons || '(不明)'}`, pc });
  }

  // NO_PROGRESS: final-push 中で 3時間前と比べて sevenDayPct が 1pt 以上増えていない
  if (latest.status === 'final-push') {
    const threeHoursAgo = latestTs - 3 * 3600_000;
    // 毎時測定のずれを許容し、3時間前に最も近い測定を選ぶ。
    let older;
    let distance = 3600_000;
    for (const row of sorted) {
      const diff = Math.abs(Date.parse(row.ts) - threeHoursAgo);
      if (diff < distance && Number.isFinite(row.sevenDayPct)) {
        older = row;
        distance = diff;
      }
    }
    if (older && typeof older.sevenDayPct === 'number' && typeof latest.sevenDayPct === 'number') {
      if (latest.sevenDayPct - older.sevenDayPct < 1) {
        alarms.push({
          type: 'NO_PROGRESS',
          detail: `final-push 中 ${older.sevenDayPct}% → ${latest.sevenDayPct}%（3時間で1pt未満）`,
          pc,
        });
      }
    }
  }

  return alarms;
}

/**
 * 直近 3 時間以内にリセットが発生したかを検出する。
 * 行の sevenDayResetsAt が nowMs の 3 時間前〜現在にあればその時刻を返す。
 * @param {Array} rows
 * @param {number} nowMs
 * @returns {number|null} リセット時刻（ms）、なければ null
 */
export function detectRecentReset(rows, nowMs) {
  const recent = rows
    .map(r => r.sevenDayResetsAt)
    .filter(Boolean)
    .map(d => Date.parse(d))
    .filter(Number.isFinite)
    .filter(ts => nowMs >= ts && nowMs <= ts + 3 * 3600_000)
    .sort((a, b) => b - a);
  return recent.length ? recent[0] : null;
}

/**
 * アカウント全体の評価。窓内で全PCが未着地かつ無活動なら ALLOCATION_MISSING。
 * @param {Array} pcResults
 * @param {number} nowMs
 * @param {number} windowStart
 * @param {number} windowEnd
 * @param {number} [landedPct]
 * @returns {Array<{ type: string, detail: string, pc: null }>}
 */
export function assessAccount(pcResults, nowMs, windowStart, windowEnd, landedPct) {
  const alarms = [];
  if (nowMs < windowStart || nowMs > windowEnd) return alarms;

  const inWindow = pcResults.filter(r => r.inWindow !== false);
  if (inWindow.length === 0) return alarms;

  // 週間枠はアカウント内で共通。
  if (inWindow.some(({ latestRow }) => hasLanded(latestRow, landedPct))) return alarms;

  const anyActive = inWindow.some(({ rows, latestRow }) =>
    (rows ?? [latestRow]).some(row => {
      const age = nowMs - Date.parse(row?.ts);
      return age >= 0 && age <= 3 * 3600_000 &&
        (row.launch === true || ['ahead', 'onpace', 'stopped'].includes(row.status));
    }));
  return anyActive ? [] : [{
    type: 'ALLOCATION_MISSING', pc: null,
    detail: `全${inWindow.length}台で直近3時間に起動も ahead・onpace・stopped の記録もありません`,
  }];
}

function readOptional(file, disk) {
  try { return disk.readFileSync(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

function append(file, line, disk) {
  disk.mkdirSync(path.dirname(file), { recursive: true });
  disk.appendFileSync(file, line + '\n');
}

function parseLines(text) {
  return String(text).split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
}

export function hasResultRecorded(home, account, pc, resetAt, disk = fs) {
  const file = path.join(home, RESULT_DIR, 'results.jsonl');
  return parseLines(readOptional(file, disk)).some(r =>
    r.account === account && r.pc === pc && r.resetAt === resetAt);
}

export function recordResetResult(home, account, pc, resetAt, finalPct, alarmsRaised, disk = fs) {
  if (hasResultRecorded(home, account, pc, resetAt, disk)) return;
  append(path.join(home, RESULT_DIR, 'results.jsonl'),
    JSON.stringify({ account, pc, resetAt, finalPct, alarmsRaised }), disk);
}

export async function loadAllDriveRows({
  hubFolderId = FOLDERS.hub, getToken = getDriveToken,
  driveFiles = { findByTitle, downloadFileContent, listFiles },
} = {}) {
  const token = await getToken();
  const [folder] = await driveFiles.findByTitle(token, 'claude-pace', hubFolderId);
  if (!folder?.id) throw new Error('Drive の claude-pace フォルダがありません');
  const rows = [];
  for (const file of await driveFiles.listFiles(token, folder.id)) {
    const stem = /^pace-(.+)\.jsonl$/i.exec(file.name)?.[1];
    if (!stem) continue;
    try {
      const data = await driveFiles.downloadFileContent(token, file.id);
      for (const row of parseLines(data)) rows.push({ ...row, host: stem });
    } catch (error) {
      throw new Error(`${file.name} の読み込み失敗 ${error.message}`);
    }
  }
  return rows;
}

function describe({ pc, latestRow: row }) {
  if (!row) return `PC ${pc} は記録なし`;
  const pct = Number.isFinite(row.sevenDayPct) ? `${row.sevenDayPct}%` : '測定値なし';
  return `PC ${pc} 最新 ${row.ts} ${pct} ${row.status}（理由 ${row.reasons?.join('、') || '記載なし'}）`;
}

function evaluate(account, pcs, rows, nowMs, config) {
  const { windowHours = 30, staleHours = 2, landedPct = (config.targetLanding ?? DEFAULT_TARGET_LANDING) - 2 } = config.resetGuard ?? {};
  const data = rows.filter(r => (!r.account || r.account === 'unknown' || r.account === account) &&
    pcs.includes(normalizePaceHost(r.host)));
  const byPc = normalizeAccountRows(data);
  const reset = determineResetWindows(data, nowMs, byPc);
  if (!reset) {
    const pcResults = pcs.map(pc => ({ pc, latestRow: byPc[pc]?.at(-1) ?? null }));
    return {
      summary: { account, resetAt: null, resetEstimated: false, inWindow: false, pcResults },
      alarms: pcResults.map(result => ({
        account, pc: result.pc, resetAt: null, type: 'STALE',
        detail: '記録なし・リセット時刻不明', latest: describe(result),
      })),
      results: [],
    };
  }
  const { resetAt, resetAtMs, estimated: resetEstimated } = reset;
  const start = resetAtMs - windowHours * 3600_000;
  const inWindow = nowMs >= start;
  const pcResults = pcs.map(pc => {
    const history = byPc[pc] ?? [];
    return { pc, rows: history, latestRow: history.at(-1) ?? null, inWindow };
  });
  const alarms = [];
  for (const result of pcResults) {
    const issues = assessPc(result.rows, nowMs, { staleHours, landedPct, windowStart: start, windowEnd: resetAtMs });
    for (const issue of issues) alarms.push({ ...issue, pc: result.pc, latest: describe(result) });
  }
  for (const issue of assessAccount(pcResults, nowMs, start, resetAtMs, landedPct)) {
    alarms.push({ ...issue, latest: pcResults.map(describe).join('、') });
  }
  const previous = detectRecentReset(data, nowMs) ?? (resetEstimated ? resetAtMs - WINDOW_MS : null);
  const results = [];
  if (previous != null && nowMs - previous <= 3 * 3600_000) {
    for (const { pc, rows } of pcResults) {
      const last = rows.findLast(r => Date.parse(r.ts) < previous &&
        Date.parse(r.ts) >= previous - WINDOW_MS && Number.isFinite(r.sevenDayPct));
      results.push({ account, pc, resetAt: new Date(previous).toISOString(), finalPct: last?.sevenDayPct ?? null });
    }
  }
  return {
    summary: { account, resetAt, resetEstimated, inWindow, pcResults: pcResults.map(({ pc, latestRow }) => ({ pc, latestRow })) },
    alarms: alarms.map(a => ({ ...a, account, resetAt })), results,
  };
}

function alarmText(a) {
  const target = a.pc ? `PC ${a.pc}` : '全体';
  return `[${a.type}] ${a.account} ${target}（リセット ${a.resetAt ?? '不明'}）${a.detail}。${a.latest ?? '最新値は取得できません'}。次の毎時40分に自動で再確認します。`.replace(/[\r\n]+/g, ' ');
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const opts = parseArgs(argv);
  const home = io.home ?? opts.home;
  const disk = io.fs ?? fs;
  const nowMs = io.nowMs ?? (opts.now ? Date.parse(opts.now) : Date.now());
  const now = new Date(nowMs).toISOString();
  const print = io.print ?? console.log;
  const report = { now, accounts: [], alarms: [], results: [], exitCode: 0 };
  function failed(account, error, type = 'GUARD_ERROR') {
    report.exitCode = 2;
    report.alarms.push({ account, pc: null, type, detail: `台帳の取得・判定失敗（${error.message}）` });
  }
  try {
    const config = io.config ?? (io.loadConfig ?? loadPaceConfig)(opts.configPath);
    const accounts = Object.entries(config.accounts).filter(([a]) => !opts.account || opts.account === a);
    if (!accounts.length) throw new Error('対象アカウントの設定がありません');
    const rows = io.rows ? [...io.rows] : await loadAllDriveRows({
      getToken: io.getDriveToken, driveFiles: io.driveFiles,
    }).catch(error => {
      failed(opts.account ?? 'all', error, 'GUARD_FETCH_FAILED');
      return null;
    });
    if (rows) {
      if (io.mergeLocal !== false) {
        const host = io.host ?? os.hostname();
        for (const row of parseLines(readOptional(paceLedgerPath(home), disk))) rows.push({ ...row, host });
      }
      const history = rows.filter(r => Date.parse(r.ts) <= nowMs);
      for (const [account, meta] of accounts) {
        try {
          const result = evaluate(account, meta.pcs.map(normalizePaceHost), history, nowMs, config);
          report.accounts.push(result.summary);
          report.alarms.push(...result.alarms);
          report.results.push(...result.results);
        } catch (error) { failed(account, error); }
      }
    }
  } catch (error) { failed(opts.account ?? 'all', error); }

  const log = path.join(home, RESULT_DIR, 'alarms.jsonl');
  const raised = opts.dryRun ? [] : parseLines(readOptional(log, disk));
  const lines = report.alarms.map(alarmText);
  for (const [index, alarm] of report.alarms.entries()) {
    if (opts.dryRun || io.skipKimInbox) continue;
    const { account, pc, type, resetAt } = alarm;
    const dedupeKey = `pace-reset-guard:${account}:${resetAt ?? (type === 'STALE' ? 'unknown' : now.slice(0, 10))}:${type}:${pc ?? 'all'}`;
    if (raised.some(r => r.dedupeKey === dedupeKey)) continue;
    try {
      const addItem = io.addItemImpl ?? (await import('./kim-inbox.mjs')).addItem;
      const item = await addItem(home, { kind: 'info', source: 'claude-pace-reset-guard', dedupeKey, text: lines[index] });
      if (item?.forwardError || item?.status === 'suppressed') throw new Error(item.forwardError || item.status);
      const entry = { account, pc, resetAt, dedupeKey };
      append(log, JSON.stringify(entry), disk);
      raised.push(entry);
    } catch (error) {
      report.exitCode = 2;
      lines.push(`kim-inbox 登録失敗 ${error.message}`);
      alarm.deliveryError = error.message;
    }
  }
  if (!opts.dryRun) {
    for (const result of report.results) {
      const { account, pc, resetAt, finalPct } = result;
      result.alarmsRaised = raised.filter(r => r.account === account && r.resetAt === resetAt && (!r.pc || r.pc === pc)).length;
      recordResetResult(home, account, pc, resetAt, finalPct, result.alarmsRaised, disk);
    }
    if (opts.summaryFile && lines.length) append(opts.summaryFile, lines.join('\n'), disk);
  }
  if (opts.json) print(JSON.stringify(report));
  else if (lines.length) lines.forEach(line => print(line));
  else print(`週間リセット監視 ${report.accounts.length}アカウント中、監視窓内 ${report.accounts.filter(a => a.inWindow).length}件、警告なし`);
  return report;
}

if (isEntry(import.meta.url)) {
  main().then(report => { process.exitCode = report.exitCode; }).catch(error => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
