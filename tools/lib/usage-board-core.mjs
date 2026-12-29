// usage-board-core.mjs — 使用量ボードの解析・判定・出力・重複抑止。ESM・Node 標準ライブラリのみ。

import { weekValueTime } from './usage-week-time.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { usageVerdict } from './usage-verdict.mjs';

// ── 定数 ──────────────────────────────────────────────
const JST_OFFSET = 9 * 60; // JST = UTC+9
const DRIVE_API_TIMEOUT_MS = 20_000;
const GIT_TIMEOUT_MS = 60_000;
const DEDUP_MINUTES = 60;
const GB_REPORTS_FOLDER_ID = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
const HEARTBEAT_CLONE_DIR_NAME = 'fleet-heartbeat-read';
const FORMAT_MARKER_V1 = 'cc-usage-standard v1';
const PROXY_RECORD_RE = /取得時刻:\s*(\S+(?:\s+\S+)?)\s*（(.+?)の心拍から\s*(.+?)\s*が代行記録）/;

// ── ヘルパー ──────────────────────────────────────────

/** JST 今日の YYYY-MM-DD */
export function todayJst(now = Date.now()) {
  const d = new Date(now + JST_OFFSET * 60_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** ISO 文字列を JST の日付文字列 YYYY-MM-DD に変換 */
function isoToJstDate(iso) {
  if (!iso) return null;
  const ms = parseTimestamp(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + JST_OFFSET * 60_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** ISO を JST HH:MM に */
export function isoToJstHm(iso) {
  if (!iso) return '';
  const ms = parseTimestamp(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms + JST_OFFSET * 60_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function parseTimestamp(value) {
  const normalized = String(value).trim().replace(/\//g, '-').replace(/\s+JST$/i, '+09:00').replace(/^(\d{4}-\d\d-\d\d)\s+(\d\d:\d\d)/, '$1T$2');
  return Date.parse(normalized);
}

/** 値のパーセント文字列 → 数値。'9%' → 9 */
function pctNum(str) {
  if (!str) return undefined;
  const m = String(str).match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : undefined;
}

/** JSON パース（失敗時 null） */
function tryJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/** タイムアウト付き promise */
function withTimeout(promise, ms) {
  let timer;
  const timerPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), ms);
  });
  return Promise.race([promise.finally(() => clearTimeout(timer)), timerPromise]);
}

// ── 解析: usage-<PC>.md ──────────────────────────────

/**
 * usage-<PC>.md を解析。戻り値:
 * { weekPct?, weekResetAt?, takenAt?, fiveHourPct?, fiveHourResetAt?, account?, format: 'v1'|'old'|null, proxyFrom?, proxyBy?, result: 'ok'|'failed'|'proxy' }
 */
export function parseUsageMd(text, pc = '') {
  if (!text || typeof text !== 'string') return { result: 'failed', reason: '空ファイル' };
  const lines = text.split(/\r?\n/);

  const result = { result: 'ok', format: null };

  // 代行記録の確認
  for (const line of lines) {
    const m = PROXY_RECORD_RE.exec(line);
    if (m) {
      result.proxyFrom = m[2].trim();
      result.proxyBy = m[3].trim();
      result.takenAt = m[1].trim();
      result.result = 'proxy';
      break;
    }
  }

  // v1 解析
  if (text.includes(FORMAT_MARKER_V1)) {
    result.format = 'v1';
    for (const line of lines) {
      // - 週間全体: 9%（リセット 2026-12-25 10:00:00 JST）
      const weekM = line.match(/-\s*週間全体:\s*(\S+)\s*（リセット\s*([^）]+)）/);
      if (weekM) { result.weekPct = pctNum(weekM[1]); result.weekResetAt = weekM[2].trim(); }

      // - 5時間枠: 12%（リセット 2026-12-19 01:40:00 JST）
      const fiveM = line.match(/-\s*5時間枠:\s*(\S+)\s*（リセット\s*([^）]+)）/);
      if (fiveM) { result.fiveHourPct = pctNum(fiveM[1]); result.fiveHourResetAt = fiveM[2].trim(); }

      // - 値の取得時刻: 2026-12-18 23:47:08 JST
      const takenM = line.match(/-\s*値の取得時刻:\s*(.+)/);
      if (takenM) result.takenAt = takenM[1].trim();

      // - 取得時刻: 2026-12-18 23:47:08 JST（代行記録が無ければこちらも値の取得時刻）
      if (!result.takenAt) {
        const fetchM = line.match(/-\s*取得時刻:\s*(\d{4}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?(?:\s+JST)?)/);
        if (fetchM) result.takenAt = fetchM[1].trim();
      }
    }
    return result;
  }

  // 旧3行形式解析
  let weekIndex = -1;
  for (const [index, line] of lines.entries()) {
    const weekM = line.match(/^(?:-\s*)?週間使用率:\s*(\S+)/);
    if (weekM) {
      weekIndex = index;
      result.weekPct = pctNum(weekM[1]);
      result.format = 'old';
    }

    const resetM = line.match(/^(?:-\s*)?リセット日時:\s*(.+)/);
    if (resetM) result.weekResetAt = resetM[1].trim();

    const takenM = line.match(/^(?:-\s*)?(?:取得時刻|値の取得時刻):\s*(.+?)(?:\s*（|$)/);
    if (takenM && !takenM[1].includes('代行記録')) {
      result.takenAt = takenM[1].trim();
    }
  }

  result.takenAt = weekValueTime(lines, weekIndex, result.takenAt);

  if (!result.format && !result.proxyFrom) {
    return { result: 'failed', reason: '未知の書式', format: null };
  }
  return result;
}

// ── 道の探索 ─────────────────────────────────────────

/** Drive for desktop の同期フォルダを探す。戻り値: 絶対パス or null */
export function discoverDriveDesktopDir({ home = os.homedir() } = {}) {
  // 環境変数で明示
  const envVar = process.env.GBREPORTS_DESKTOP_DIR;
  if (envVar && fs.existsSync(envVar)) return envVar;

  // ドライブ文字 D〜Z を探索
  const subPath = path.join('.shortcut-targets-by-id', GB_REPORTS_FOLDER_ID, 'gb-reports');
  for (let code = 68; code <= 90; code++) {
    const letter = String.fromCharCode(code);
    const candidate = path.join(`${letter}:`, subPath);
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch { /* ドライブ無し or パス無し */ }
  }
  return null;
}

/**
 * Drive API (Path A) で usage-<PC>.md を読む。
 * 戻り値: { ok, text?, reason? }
 */
export async function readDriveApiFile(pc, fileName, { token, folderId = GB_REPORTS_FOLDER_ID, fetchImpl = globalThis.fetch, signal } = {}) {
  const listUrl = `https://www.googleapis.com/drive/v3/files?q=%27${folderId}%27+in+parents+and+name=%27${fileName}%27&fields=files(id,name)&pageSize=10`;
  const listRes = await fetchImpl(listUrl, { headers: { Authorization: `Bearer ${token}` }, signal });
  if (!listRes.ok) return { ok: false, reason: `一覧取得失敗 HTTP ${listRes.status}` };
  const listJson = await listRes.json();
  const files = listJson.files || [];
  if (files.length === 0) return { ok: false, reason: 'ファイル無し' };
  const fileId = files[0].id;
  const dlUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`;
  const dlRes = await fetchImpl(dlUrl, { headers: { Authorization: `Bearer ${token}` }, signal });
  if (!dlRes.ok) return { ok: false, reason: `ダウンロード失敗 HTTP ${dlRes.status}` };
  const text = await dlRes.text();
  return { ok: true, text };
}

/**
 * Path A: Drive API を使用して全PCの usage-<PC>.md と heartbeat-<PC>.json を読む。
 * 戻り値: { ok, byPc: { [pc]: { usageMd?, heartbeat? } }, reason? }
 */
export async function readPathA(pcs, config, { home = os.homedir(), fetchImpl = globalThis.fetch } = {}) {
  const folderId = config.driveFolderId || GB_REPORTS_FOLDER_ID;
  let token;
  try {
    const { getDriveToken } = await import('./drive-auth.mjs');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DRIVE_API_TIMEOUT_MS);
    try {
      token = await getDriveToken({ signal: controller.signal, fetchImpl });
    } finally { clearTimeout(timeout); }
  } catch (e) {
    return { ok: false, reason: `トークン取得失敗: ${e.message?.slice(0, 100) || e}`, byPc: {} };
  }

  const byPc = {};
  for (const pc of pcs) {
    const usageMd = await readDriveApiFile(pc, `usage-${pc}.md`, { token, folderId, fetchImpl });
    byPc[pc] = { usageMd: usageMd.ok ? usageMd.text : null, usageError: usageMd.ok ? null : usageMd.reason };
  }
  return { ok: true, byPc };
}

/**
 * Path B: Drive for desktop の同期フォルダから読む。
 * 戻り値: { ok, syncDir?, byPc: { [pc]: { usageMd?, mtimeMs? } }, reason? }
 */
export function readPathB(pcs, { home = os.homedir() } = {}) {
  const syncDir = discoverDriveDesktopDir({ home });
  if (!syncDir) return { ok: false, reason: '同期フォルダが見つかりません', byPc: {} };

  const byPc = {};
  for (const pc of pcs) {
    const filePath = path.join(syncDir, `usage-${pc}.md`);
    try {
      const stat = fs.statSync(filePath);
      const text = fs.readFileSync(filePath, 'utf8');
      byPc[pc] = { usageMd: text, mtimeMs: stat.mtimeMs };
    } catch (e) {
      byPc[pc] = { usageMd: null, usageError: e.code === 'ENOENT' ? 'ファイル無し' : e.message?.slice(0, 100) };
    }
  }
  return { ok: true, syncDir, byPc };
}

/**
 * Path C: fleet-heartbeat ブランチを git fetch して読む（clone は専用ディレクトリ）。
 * 戻り値: { ok, byPc: { [pc]: { usageBeats?, stalledLog?, usage?, at? } }, reason? }
 */
export async function readPathC(pcs, { home = os.homedir(), exec = execFileSync, now = Date.now() } = {}) {
  const cloneDir = path.join(home, '.claude', HEARTBEAT_CLONE_DIR_NAME);
  const remote = 'origin';
  const branch = 'fleet-heartbeat';
  const gitArgs = ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false'];

  // clone が無ければ作成
  if (!fs.existsSync(path.join(cloneDir, '.git'))) {
    try {
      const repoDir = path.join(home, '.claude', 'nightly-repo');
      let remoteUrl;
      if (fs.existsSync(path.join(repoDir, '.git'))) {
        remoteUrl = String(exec('git', [...gitArgs, 'remote', 'get-url', 'origin'], { cwd: repoDir, encoding: 'utf8', timeout: 10_000, windowsHide: true })).trim();
      }
      if (!remoteUrl) {
        // 探索: 起動元が worktree の場合
        const wtGitDir = path.join(process.cwd(), '.git');
        if (fs.existsSync(wtGitDir) && fs.statSync(wtGitDir).isFile()) {
          const gitdirContent = fs.readFileSync(wtGitDir, 'utf8').trim();
          const m = /^gitdir:\s*(.+?)\/\.git(?:\s|$)/.exec(gitdirContent);
          if (m) {
            remoteUrl = String(exec('git', [...gitArgs, 'remote', 'get-url', 'origin'], { cwd: m[1], encoding: 'utf8', timeout: 10_000, windowsHide: true })).trim();
          }
        }
      }
      if (!remoteUrl) remoteUrl = 'origin';
      fs.mkdirSync(path.dirname(cloneDir), { recursive: true });
      exec('git', [...gitArgs, 'clone', '--depth', '1', '--filter=blob:none', remoteUrl, cloneDir], { encoding: 'utf8', timeout: GIT_TIMEOUT_MS, windowsHide: true });
    } catch (e) {
      return { ok: false, reason: `clone 失敗: ${e.message?.slice(0, 100) || e}`, byPc: {} };
    }
  }

  // fetch
  try {
    exec('git', [...gitArgs, 'fetch', remote, `+${branch}:refs/remotes/${remote}/${branch}`, '--depth', '1', '--filter=blob:none'], { cwd: cloneDir, encoding: 'utf8', timeout: GIT_TIMEOUT_MS, windowsHide: true });
  } catch (e) {
    return { ok: false, reason: `fetch 失敗: ${e.message?.slice(0, 100) || e}`, byPc: {} };
  }

  const byPc = {};
  for (const pc of pcs) {
    // usage-beats/<PC>.jsonl の末尾
    let usageBeats = null;
    try {
      const raw = String(exec('git', [...gitArgs, 'show', `${remote}/${branch}:usage-beats/${pc}.jsonl`], { cwd: cloneDir, encoding: 'utf8', timeout: 60_000, windowsHide: true })).trim();
      const lines = raw.split(/\r?\n/).filter(Boolean);
      usageBeats = lines.slice(-10).map(l => tryJson(l)).filter(Boolean);
    } catch { /* ファイル無し */ }

    // stalled-sessions/<PC>.log の末尾
    let stalledLog = null;
    let usage = null;
    let at = null;
    try {
      const raw = String(exec('git', [...gitArgs, 'show', `${remote}/${branch}:stalled-sessions/${pc}.log`], { cwd: cloneDir, encoding: 'utf8', timeout: 60_000, windowsHide: true })).trim();
      const lines = raw.split(/\r?\n/).filter(Boolean);
      stalledLog = lines.slice(-5).map(l => tryJson(l)).filter(Boolean);
      // 末尾行に usage があれば週間値として使う
      const last = stalledLog.at(-1);
      if (last) {
        at = last.at;
        if (last.usage && typeof last.usage === 'object') {
          usage = {
            sevenDay: last.usage.sevenDay,
            sevenDayResetsAt: last.usage.sevenDayResetsAt,
            takenAt: last.usage.takenAt,
            seatGuard: last.seatGuard,
          };
        }
        // seatGuard 内の usage-N を週間値の上限情報として保持
        if (!usage && last.seatGuard && typeof last.seatGuard === 'string') {
          const sgMatch = last.seatGuard.match(/usage-(\d+)/);
          if (sgMatch) {
            usage = { seatGuardWeeklyCap: Number(sgMatch[1]), at: last.at };
          }
        }
      }
    } catch { /* ファイル無し */ }

    byPc[pc] = { usageBeats, stalledLog, usage, at };
  }
  return { ok: true, byPc };
}

/**
 * 手元ローカルファイルから読む。
 */
export function readLocal(pc, { home = os.homedir() } = {}) {
  const filePath = path.join(home, 'gb-reports', `usage-${pc}.md`);
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    const stat = fs.statSync(filePath);
    return { ok: true, text, mtimeMs: stat.mtimeMs };
  } catch (e) {
    return { ok: false, reason: e.code === 'ENOENT' ? 'ファイル無し' : e.message?.slice(0, 100) };
  }
}

// ── 判定 ──────────────────────────────────────────────

/**
 * 1台分のデータを基に判定。戻り値: BoardRow
 */
export function judge(pc, data, partnerData, pathResults, { home = os.homedir(), now = Date.now(), accounts = {} } = {}) {
  if (!data.account && accounts[pc]) data.account = accounts[pc];
  if (partnerData && !partnerData.account && partnerData.pc && accounts[partnerData.pc]) partnerData.account = accounts[partnerData.pc];

  const today = todayJst(now);
  const row = { pc, account: data.account || '', status: '原因あり' };
  const JST_OFFSET_MIN = 540;

  function formatJst(ms) {
    const d = new Date(ms + JST_OFFSET_MIN * 60_000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const h = String(d.getUTCHours()).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    return `${y}-${m}-${day} ${h}:${min} JST`;
  }

  /** 判定が急増または前の週なら status を '未確認' に変更する */
  function markIfUnconfirmed(row) {
    const verdict = usageVerdict({ weekPct: row.weekPct, weekResetAt: row.weekResetAt, takenAt: row.takenAt, prev: null, now });
    if (verdict.codes.includes('jump') || verdict.codes.includes('past_reset')) {
      row.status = '未確認';
      row.cause = verdict.reasons.join('／');
      row.action = '値を人に伝えない・期限の根拠にしない。次回の取得で再判定';
      row.estimate = formatJst(now + 30 * 60_000);
    }
  }

  function nextJst20(nowMs) {
    const d = new Date(nowMs + JST_OFFSET_MIN * 60_000);
    let h = d.getUTCHours();
    let m = d.getUTCMinutes();
    if (m >= 20) { h++; m = 20; } else { m = 20; }
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m, 0, 0) - JST_OFFSET_MIN * 60_000);
    return next.getTime();
  }

  if (data.weekPct !== undefined && data.weekResetAt && data.takenAt) {
    const takenDate = isoToJstDate(data.takenAt);
    if (takenDate === today) {
      row.status = '当日値';
      row.weekPct = data.weekPct;
      row.weekResetAt = data.weekResetAt;
      row.takenAt = data.takenAt;
      row.source = data.source || '手元';
      row.fiveHourPct = data.fiveHourPct;
      markIfUnconfirmed(row);
      return row;
    }
  }

  if (data.result === 'proxy' && data.takenAt) {
    const takenDate = isoToJstDate(data.takenAt);
    if (takenDate === today) {
      row.status = '当日値';
      row.weekPct = data.weekPct;
      row.weekResetAt = data.weekResetAt;
      row.takenAt = data.takenAt;
      row.source = `代行（${data.proxyBy} → ${data.proxyFrom}）`;
      markIfUnconfirmed(row);
      return row;
    }
  }

  if (data.heartbeatUsage && data.heartbeatUsage.sevenDay !== undefined && data.heartbeatUsage.takenAt) {
    const takenDate = isoToJstDate(data.heartbeatUsage.takenAt);
    if (takenDate === today) {
      row.status = '当日値';
      row.weekPct = data.heartbeatUsage.sevenDay;
      row.weekResetAt = data.heartbeatUsage.sevenDayResetsAt;
      row.takenAt = data.heartbeatUsage.takenAt;
      row.source = `${data.source || '道C'}（心拍内の usage）`;
      markIfUnconfirmed(row);
      return row;
    }
  }

  if (partnerData && partnerData.weekPct !== undefined && partnerData.weekResetAt && partnerData.takenAt) {
    const takenDate = isoToJstDate(partnerData.takenAt);
    if (takenDate === today) {
      const sameAccount = data.account && partnerData.account && data.account === partnerData.account;
      if (sameAccount) {
        const ownReset = data.weekResetAt || data.lastKnownResetAt;
        const bothReset = ownReset && partnerData.weekResetAt;
        // 書き方の違い（秒・注記の有無）を無視し、日付と時:分で比べる
        // ISO（UTC・オフセット付き）は JST に直してから比べる（usage-beat はリセット時刻を ISO で持つ）
        const resetKey = s => {
          const str = String(s);
          if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str) && !Number.isNaN(Date.parse(str))) {
            return new Date(Date.parse(str) + JST_OFFSET * 60_000).toISOString().slice(0, 16).replace('T', ' ');
          }
          return str.match(/\d{4}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}/)?.[0].replace(/\//g, '-').replace(/\s+/, ' ') ?? str;
        };
        if (!bothReset || resetKey(ownReset) === resetKey(partnerData.weekResetAt)) {
          row.status = `当日値（相方 ${partnerData.pc}）`;
          row.weekPct = partnerData.weekPct;
          row.weekResetAt = partnerData.weekResetAt;
          row.takenAt = partnerData.takenAt;
          row.source = `同じ枠 ${partnerData.pc} の実測 ${isoToJstHm(partnerData.takenAt)}`;
          row.fiveHourPct = partnerData.fiveHourPct;
          markIfUnconfirmed(row);
          return row;
        }
      }
    }
  }

  row.status = '復旧中';

  const lastBeatAt = data.lastBeatAt;
  const lastHeartbeatAt = data.lastHeartbeatAt;
  const beatAge = lastBeatAt ? now - Date.parse(lastBeatAt) : Infinity;
  const heartbeatAge = lastHeartbeatAt ? now - Date.parse(lastHeartbeatAt) : Infinity;
  const beatFresh = beatAge < 30 * 60_000 && beatAge >= 0;
  const heartbeatFresh = heartbeatAge < 90 * 60_000 && heartbeatAge >= 0;

  const pathASoloFailureCount = countPathASoloFailures(pathResults);
  let prefix = '';
  if (pathASoloFailureCount >= 3) prefix = '報告の道（keyserve→gws）が故障中。';

  if (beatFresh && data.usageApiFailed) {
    let est = now + 10 * 60_000;
    if (data.retryAfterUntil) {
      const parsed = Date.parse(data.retryAfterUntil);
      if (!isNaN(parsed)) est = parsed + 10 * 60_000;
    }
    row.cause = `${prefix}使用量API失敗（${data.usageApiFailed}）・PC稼働中`;
    row.action = 'usage-beat が Retry-After 後に自動で取り直す';
    row.estimate = formatJst(est);
    return row;
  }

  if (beatFresh) {
    if (data.heartbeatUsage && data.heartbeatUsage.sevenDay !== undefined && data.heartbeatUsage.takenAt) {
      const takenDate = isoToJstDate(data.heartbeatUsage.takenAt);
      if (takenDate !== today) {
        row.cause = `${prefix}使用量の値が当日でない・PC稼働中`;
        row.action = 'usage-beat の次回実行で取得';
        row.estimate = formatJst(now + 10 * 60_000);
        return row;
      }
    } else {
      row.cause = `${prefix}使用量の値が当日でない・PC稼働中`;
      row.action = 'usage-beat の次回実行で取得';
      row.estimate = formatJst(now + 10 * 60_000);
      return row;
    }
  }

  if (!beatFresh && heartbeatFresh) {
    const mins = Math.round(heartbeatAge / 60_000);
    row.cause = `${prefix}PC稼働中（毎時心拍 ${mins}分前）・10分心拍 usage-beat 未導入`;
    row.action = '毎時の自己導入（次回 :20）で usage-beat を登録';
    const next20 = nextJst20(now);
    row.estimate = formatJst(next20 + 30 * 60_000);
    return row;
  }

  {
    const beatInfo = lastBeatAt ? `${Math.round(beatAge / 60_000)}分前` : '記録なし';
    const hbInfo = lastHeartbeatAt ? `${Math.round(heartbeatAge / 60_000)}分前` : '記録なし';
    row.cause = `${prefix}PC停止疑い（最後の心拍 ${hbInfo}／${beatInfo}）`;
    row.action = 'fleet-mail で当該PCへ usage-beat --once と register-usage-beat -Ensure の実行を依頼。2時間戻らなければ kim-inbox で電源・ネット確認を依頼';
    row.estimate = formatJst(now + 30 * 60_000);
    return row;
  }
}

/** 道Aだけが同時に3台以上で止まっているかカウント */
function countPathASoloFailures(pathResults) {
  if (!pathResults || !pathResults.A) return 0;
  if (pathResults.A.ok !== false) return 0;
  // 道Aが失敗していて、かつ道B/C が新しい（ok）PCが3台以上あるか
  let count = 0;
  for (const [pc, result] of Object.entries(pathResults.A.byPc || {})) {
    if (result.usageMd === null) {
      // pathB か pathC がこのPCで ok か
      const bOk = pathResults.B?.byPc?.[pc]?.usageMd != null;
      const cOk = pathResults.C?.byPc?.[pc]?.stalledLog?.length > 0;
      if (bOk || cOk) count++;
    }
  }
  return count;
}

// ── 不変条件 ──────────────────────────────────────────

/**
 * 不変条件: 各行は「当日値」か「原因・アクション・見込み時刻が全部ある」のどちらか。
 * 違反は例外に。selftest で使うため export。
 */
export function invariantCheck(rows) {
  if (!Array.isArray(rows)) throw new Error('rows must be an array');
  for (const row of rows) {
    if (String(row.status).startsWith('当日値')) {
      if (row.weekPct === undefined || !row.weekResetAt || !row.takenAt) {
        throw new Error(`不変条件違反: PC ${row.pc} は「当日値」だが週間値または取得時刻が不足しています`);
      }
      continue;
    }
    // 「復旧中」は原因・アクション・見込み時刻（実時刻）が全部必要
    if (!row.cause || !row.action || !row.estimate || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} JST$/.test(row.estimate)) {
      throw new Error(
        `不変条件違反: PC ${row.pc} は「当日値」でもなく原因・アクション・見込み時刻も不足しています\n` +
        `  cause=${JSON.stringify(row.cause)} action=${JSON.stringify(row.action)} estimate=${JSON.stringify(row.estimate)}`
      );
    }
  }
  return true;
}

// ── 状態・重複抑止 ──────────────────────────────────

const STATE_FILE = path.join(os.homedir(), '.claude', 'usage-board-state.json');

export function loadDedupState({ home = os.homedir() } = {}) {
  try {
    const raw = fs.readFileSync(path.join(home, '.claude', 'usage-board-state.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.actions)) return parsed;
  } catch { /* ファイル無し or 破損 */ }
  return { actions: [] };
}

export function saveDedupState(state, { home = os.homedir() } = {}) {
  const file = path.join(home, '.claude', 'usage-board-state.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 60分以上経ったエントリを除去
  const cutoff = Date.now() - DEDUP_MINUTES * 60_000;
  state.actions = (state.actions || []).filter(a => a.at && Date.parse(a.at) > cutoff);
  fs.writeFileSync(file, JSON.stringify(state, null, 2));
}

/**
 * 同じPC・同じ種類のアクションが60分以内に実行済みなら false を返す。
 * 未実行なら state に追加して true。
 */
export function deduplicateAction(pc, actionType, state, { now = Date.now() } = {}) {
  if (!state || !state.actions) return true;
  const cutoff = now - DEDUP_MINUTES * 60_000;
  const existing = state.actions.find(a => a.pc === pc && a.type === actionType && Date.parse(a.at) > cutoff);
  if (existing) return false;
  state.actions.push({ pc, type: actionType, at: new Date(now).toISOString() });
  return true;
}

// ── 出力 ──────────────────────────────────────────────

/** 道の成否を表形式に */
function formatPathResultSummary(pathResults) {
  const lines = [];
  for (const key of ['A', 'B', 'C']) {
    const pr = pathResults[key];
    if (!pr) { lines.push(`| ${key} | - | 未実行 |`); continue; }
    lines.push(`| ${key} | ${pr.ok ? '✅' : '❌'} | ${(pr.reason || (pr.ok ? '成功' : '失敗'))?.slice(0, 80)} |`);
  }
  return lines.join('\n');
}

export function formatBoardMd(generatedAt, pathResults, rows) {
  const jstDate = () => {
    const d = new Date(Date.now() + JST_OFFSET * 60_000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} JST`;
  };

  let md = `# Claude Code 使用量ボード\n\n生成時刻: ${jstDate()}\n\n`;
  md += '## 道の成否\n\n| 道 | 結果 | 理由 |\n|---|---|---|\n';
  md += formatPathResultSummary(pathResults);
  md += '\n\n';

  md += '## 使用量一覧\n\n';
  md += '| PC | アカウント | 状態 | 週間% | リセット | 値の取得時刻 | 出所 | 原因 | アクション | 見込み |\n';
  md += '|---|---|---|---|---|---|---|---|---|---|\n';

  for (const row of rows) {
    const pct = row.weekPct !== undefined ? `${row.weekPct}%` : (row.status === '当日値' ? '-' : '');
    const reset = row.weekResetAt || '';
    const taken = row.takenAt || '';
    const source = row.source || '';
    const cause = row.cause || '';
    const action = row.action || '';
    const estimate = row.estimate || '';
    md += `| ${row.pc} | ${row.account} | ${row.status} | ${pct} | ${reset} | ${taken} | ${source} | ${cause} | ${action} | ${estimate} |\n`;
  }

  md += '\n';
  return md;
}

export function formatBoardJson(generatedAt, pathResults, rows) {
  return {
    generatedAt: new Date().toISOString(),
    pathResults: {
      A: { ok: pathResults.A?.ok ?? false, reason: pathResults.A?.reason || '' },
      B: { ok: pathResults.B?.ok ?? false, reason: pathResults.B?.reason || '' },
      C: { ok: pathResults.C?.ok ?? false, reason: pathResults.C?.reason || '' },
    },
    rows: rows.map(r => ({
      pc: r.pc,
      account: r.account,
      status: r.status,
      weekPct: r.weekPct,
      weekResetAt: r.weekResetAt,
      takenAt: r.takenAt,
      source: r.source,
      cause: r.cause,
      action: r.action,
      estimate: r.estimate,
      fiveHourPct: r.fiveHourPct,
    })),
  };
}

/** 一時ファイル→rename で原子性を確保 */
export function writeAtomic(filePath, content) {
  const tmp = filePath + '.tmp.' + process.pid;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

// ── 全PC読み取り ──────────────────────────────────────

/**
 * 全PCのデータを alt に従って読み取る。
 * 戻り値: { dataByPc, pathResults }
 *   dataByPc[pc] = { weekPct?, weekResetAt?, takenAt?, account?, source?, heartbeatUsage?, lastHeartbeatAt?, usageApiFailed? }
 */
export async function readAllPcs(config, { home = os.homedir(), now = Date.now(), signal } = {}) {
  const alt = config.alt || {};
  const partnerMap = config.partnerMap || {};
  const pcs = config.pcs || [];

  // 道の実行
  const pathA = await readPathA(pcs, config, { home, fetchImpl: globalThis.fetch });
  const pathB = readPathB(pcs, { home });
  const pathC = await readPathC(pcs, { home, now });

  const pathResults = { A: pathA, B: pathB, C: pathC };
  const dataByPc = {};
  const partnerReadings = {};

  for (const pc of pcs) {
    const alts = alt[pc] || ['fleet-git'];
    const pcData = { pc, account: '' };
    let found = false;

    for (const altStep of alts) {
      if (signal?.aborted) break;

      if (altStep === 'local' && String(pc) === String(config.thisPc || '011')) {
        const local = readLocal(pc, { home });
        if (local.ok && local.text) {
          const parsed = parseUsageMd(local.text, pc);
          Object.assign(pcData, parsed);
          pcData.source = '手元';
          found = true;
          break;
        }
      }

      if (altStep === 'drive-api') {
        const result = pathA.byPc[pc];
        if (result?.usageMd) {
          const parsed = parseUsageMd(result.usageMd, pc);
          Object.assign(pcData, parsed);
          pcData.source = '道A (Drive API)';
          found = true;
          break;
        }
      }

      if (altStep === 'drive-desktop') {
        const result = pathB.byPc[pc];
        if (result?.usageMd) {
          const parsed = parseUsageMd(result.usageMd, pc);
          Object.assign(pcData, parsed);
          pcData.source = '道B (Drive for desktop)';
          found = true;
          break;
        }
      }

      if (altStep === 'fleet-git') {
        const result = pathC.byPc[pc];
        if (result) {
          pcData.lastHeartbeatAt = result.at;

          // stalled log に usage があれば
          if (result.usage && result.usage.sevenDay !== undefined) {
            pcData.heartbeatUsage = result.usage;
            pcData.source = '道C（心拍内の usage）';
            // 使える値として保持
            if (result.usage.takenAt) {
              pcData.takenAt = result.usage.takenAt;
              pcData.weekPct = result.usage.sevenDay;
              pcData.weekResetAt = result.usage.sevenDayResetsAt;
            }
          }

          // usage-beats の末尾をチェック
          if (result.usageBeats?.length > 0) {
            const lastBeat = result.usageBeats.at(-1);
            if (lastBeat?.usage) {
              if (!pcData.heartbeatUsage) pcData.heartbeatUsage = {};
              if (lastBeat.usage.weekPct !== undefined) pcData.heartbeatUsage.sevenDay = lastBeat.usage.weekPct;
              if (lastBeat.usage.weekResetAt) pcData.heartbeatUsage.sevenDayResetsAt = lastBeat.usage.weekResetAt;
              if (lastBeat.usage.valueTakenAt) pcData.heartbeatUsage.takenAt = lastBeat.usage.valueTakenAt;
              pcData.source = '道C（usage-beats）';
            }
            // API 失敗情報
            if (lastBeat?.usage?.result === 'failed') {
              pcData.usageApiFailed = lastBeat.usage.failReason || '不明';
              pcData.retryAfterUntil = lastBeat.usage.retryAfterUntil;
            }
          }

          // account は stalled の末尾行から
          if (result.stalledLog?.length > 0) {
            const lastStalled = result.stalledLog.at(-1);
            if (lastStalled?.account && !pcData.account) {
              pcData.account = lastStalled.account;
            }
          }

          // usage-beats のアカウントも
          if (result.usageBeats?.length > 0) {
            const lastBeat = result.usageBeats.at(-1);
            if (lastBeat?.account && !pcData.account) {
              pcData.account = lastBeat.account;
            }
          }

          // usage.md が道C でも見つかるなら
          found = true;
          break;
        }
      }

      if (altStep === 'partner') {
        const partner = partnerMap[pc];
        if (partner) {
          // 相方は後で埋める
          pcData.partner = partner;
          // とりあえず道C も試す
          const result = pathC.byPc[pc];
          if (result) {
            pcData.lastHeartbeatAt = result.at;
            if (result.usage && result.usage.sevenDay !== undefined) {
              pcData.heartbeatUsage = result.usage;
              pcData.source = '道C（心拍内の usage）';
            }
            if (result.stalledLog?.length > 0) {
              const last = result.stalledLog.at(-1);
              if (last?.account) pcData.account = last.account;
            }
          }
        }
      }
    }

    dataByPc[pc] = pcData;
  }

  // 相方データを解決（partnerData を dataByPc から埋める）
  for (const [pc, pcData] of Object.entries(dataByPc)) {
    if (pcData.partner && dataByPc[pcData.partner]) {
      pcData.partnerData = dataByPc[pcData.partner];
    }
  }

  return { dataByPc, pathResults };
}
