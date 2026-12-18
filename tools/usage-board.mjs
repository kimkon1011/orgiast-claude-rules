#!/usr/bin/env node
// usage-board.mjs — 全PCの使用率を Drive 上の usage-<PC>.md から収集し表を生成する。
// 停止したPCには fleet-mail で再収集を依頼し、結果を gb-reports/usage-board.md と Drive に書き込む。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getDriveToken, driveApi } from './lib/drive-auth.mjs';
import { parseEnvText } from './env-kv.mjs';
import { isEntry } from './is-entry.mjs';
import { heartbeatFresh } from './order-pickup-watch.mjs';

const FOLDER_ID = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
const GROBO_FOLDER_ID = '1mJZtxgRV3SoG_91UsuEu7Cosx7wzK7Tk';
const MARKDOWN_DIR = path.join(os.homedir(), 'gb-reports');
const MARKDOWN_FILE = 'usage-board.md';
const DRY_RUN_MARKDOWN_FILE = 'usage-board.dryrun.md';
const STATE_FILE = path.join(os.homedir(), '.claude', 'usage-board-state.json');
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DEDUP_MS = 120 * 60 * 1000; // 120分
const RETRY_AFTER_MS = 30 * 60 * 1000; // 再試行後30分
const MINUTE = 60_000;
const REPO_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const STALE_MINUTES = 75; // 75分以内を新鮮と判定

/** テスト用: config パス override。*/
export let configPath = new URL('../config/usage-fallback.json', import.meta.url);

export function loadConfig() {
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (!Array.isArray(raw?.pcs)) throw new Error('config/usage-fallback.json の形式が不正です（pcs 配列が必要）');
  for (const entry of raw.pcs) {
    if (!entry.pc || !Array.isArray(entry.fallbacks)) throw new Error(`config/usage-fallback.json: pc=${entry.pc} の fallbacks が不正`);
  }
  return raw.pcs;
}

export function jstFormat(ms) {
  const d = new Date(ms + JST_OFFSET_MS);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function jstShort(ms) {
  const d = new Date(ms + JST_OFFSET_MS);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * GitHub の fleet-heartbeat ブランチにある stalled-sessions/<PC>.log から
 * 最新の usage-N 値をパースする。
 * @param {string} logText - JSON Lines 形式のログ
 * @returns {{ at: number, value: number }|null}
 */
export function parseGitHubHeartbeat(logText) {
  if (!logText) return null;
  const lines = logText.trim().split('\n').filter(Boolean);
  let latest = null;
  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      if (!obj.at || !obj.seatGuard) continue;
      const usageMatch = obj.seatGuard.match(/usage-(\d+)/);
      if (!usageMatch) continue;
      const at = new Date(obj.at).getTime();
      if (!Number.isFinite(at)) continue;
      if (!latest || at > latest.at) {
        latest = { at, value: parseInt(usageMatch[1], 10) };
      }
    } catch { /* パース不能行はスキップ */ }
  }
  return latest;
}

/**
 * GitHub リポジトリの fleet-heartbeat ブランチから特定PCの心拍を取得する。
 * @param {string} pc
 * @param {string} [repoRoot=REPO_ROOT]
 * @param {Function} [gitExec=execFileSync]
 * @returns {{ at: number, value: number, fetchFailed: boolean }|null}
 */
export function fetchHeartbeatForPC(pc, repoRoot = REPO_ROOT, gitExec = execFileSync) {
  const filePath = `stalled-sessions/${pc}.log`;
  let fetchFailed = false;
  try {
    gitExec('git', ['-C', repoRoot, 'fetch', '-q', 'origin', 'fleet-heartbeat'], { timeout: 5000, stdio: 'pipe' });
  } catch {
    fetchFailed = true;
  }
  try {
    const result = gitExec('git', ['-C', repoRoot, 'show', `origin/fleet-heartbeat:${filePath}`], { timeout: 5000, stdio: 'pipe', encoding: 'utf8' });
    const parsed = parseGitHubHeartbeat(result);
    if (parsed) return { ...parsed, fetchFailed };
    return null;
  } catch {
    return null;
  }
}

/** Drive フォルダ内でファイル検索。戻り値: { files, duplicates } */
export async function searchDriveFiles(token, folderId, name, driveApiFn = driveApi) {
  const q = `'${folderId}' in parents and name = '${name.replace(/'/g, "\\'")}' and trashed = false`;
  const params = new URLSearchParams({
    q, fields: 'files(id,name,modifiedTime)', pageSize: '100', orderBy: 'modifiedTime desc',
  });
  const res = await driveApiFn(token, `https://www.googleapis.com/drive/v3/files?${params}`);
  const json = await res.json();
  const files = json.files || [];
  const duplicates = files.length > 1 ? files.length - 1 : 0;
  return { files, duplicates };
}

/** Drive ファイルの内容を文字列として読み取り。*/
export async function readDriveFileContent(token, fileId, driveApiFn = driveApi) {
  const res = await driveApiFn(token, `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
  return await res.text();
}

/**
 * usage-<PC>.md の本文を解析。cc-usage-standard v1 / 旧書式対応。
 * @returns {{ overall: string|null, fiveHour: string|null, time: string|null, fetchResult: string|null }}
 */
export function parseUsageContent(body) {
  const result = { overall: null, fiveHour: null, time: null, fetchResult: null };
  if (!body) return result;

  let m = body.match(/週間全体:\s*(\d+(?:\.\d+)?)%/);
  if (m) result.overall = m[1];

  m = body.match(/5時間枠:\s*(\d+(?:\.\d+)?)%/);
  if (m) result.fiveHour = m[1];

  if (!result.overall) {
    m = body.match(/週間使用率:\s*(\d+(?:\.\d+)?)%/);
    if (m) result.overall = m[1];
  }
  if (!result.fiveHour) {
    m = body.match(/5時間枠使用率:\s*(\d+(?:\.\d+)?)%/);
    if (m) result.fiveHour = m[1];
  }

  m = body.match(/取得時刻:\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)\s*JST/);
  if (m) {
    result.time = m[1].replace(/\//g, '-');
  } else {
    m = body.match(/取得時刻:\s*(\d{1,2}[/-]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)\s*JST/);
    if (m) result.time = m[1];
  }

  m = body.match(/取得結果:\s*(.+)/m);
  if (m) result.fetchResult = m[1].trim();

  // 新しい書式: 理由: の行（取得結果が無い場合のみ）
  if (!result.fetchResult) {
    m = body.match(/理由:\s*(.+?)(?:\r?\n|$)/m);
    if (m) result.fetchResult = m[1].trim();
  }

  return result;
}

/**
 * 本文から最後に成功した（数値が取れた）エントリを探す。
 * 現在エントリ（先頭）は除き、過去行のみ対象。
 * @returns {{ overall: string, time: string }|null}
 */
export function findLastSuccessful(body) {
  if (!body) return null;
  // エントリごとに分割（取得時刻: または - 取得時刻: を行頭で区切る）
  const sections = body.split(/(?=^(?:- )?取得時刻:)/m);
  // sections[0] は先頭の余白、sections[1] が現在エントリ
  // sections[2]以降が過去エントリ
  if (sections.length < 2) return null;
  // sections[0] が空でない場合は、それが現在エントリ
  const startIndex = sections[0].trim() === '' ? 1 : 0;
  for (let i = startIndex + 1; i < sections.length; i++) {
    const timeM = sections[i].match(/取得時刻:\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2})/);
    const valM = sections[i].match(/(?:週間全体|週間使用率):\s*(\d+(?:\.\d+)?)%/);
    if (timeM && valM) {
      return { overall: valM[1], time: timeM[1].replace(/\//g, '-') };
    }
  }
  return null;
}

/**
 * 本文に2回連続の HTTP 429 エントリがあり、60分超の span か。
 */
export function hasConsecutive429(body, now) {
  if (!body) return false;
  const sections = body.split(/(?=^(?:- )?取得時刻:)/m);
  // 現在＋過去1件以上必要
  if (sections.length < 2) return false;
  // sections[0] が空でない場合は、それが現在エントリ
  const startIndex = sections[0].trim() === '' ? 1 : 0;
  if (sections.length < startIndex + 2) return false;
  // 現在エントリが 429
  const cur429 = /理由:\s*HTTP\s*429/i.test(sections[startIndex]) || /取得結果:\s*HTTP\s*429/i.test(sections[startIndex]);
  if (!cur429) return false;
  // 過去エントリが 429
  const prev429 = /理由:\s*HTTP\s*429/i.test(sections[startIndex + 1]) || /取得結果:\s*HTTP\s*429/i.test(sections[startIndex + 1]);
  if (!prev429) return false;
  // 時間差
  const curTimeM = sections[startIndex].match(/取得時刻:\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2})/);
  const prevTimeM = sections[startIndex + 1].match(/取得時刻:\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2})/);
  if (!curTimeM || !prevTimeM) return false;
  const curTime = parseJstTime(curTimeM[1].replace(/\//g, '-'), now);
  const prevTime = parseJstTime(prevTimeM[1].replace(/\//g, '-'), now);
  if (curTime === null || prevTime === null) return false;
  return (curTime - prevTime) >= 60 * 60 * 1000;
}

/** JST 時刻文字列 → Unix エポック ms。形式 "YYYY-MM-DD HH:MM" または "MM/DD HH:MM"。*/
export function parseJstTime(timeStr, now = Date.now()) {
  if (!timeStr) return null;
  const m1 = timeStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})/);
  let year, month, day, hour, minute;
  if (m1) {
    year = parseInt(m1[1], 10);
    month = parseInt(m1[2], 10) - 1;
    day = parseInt(m1[3], 10);
    hour = parseInt(m1[4], 10);
    minute = parseInt(m1[5], 10);
  } else {
    const m2 = timeStr.match(/^(\d{1,2})[/-](\d{1,2})\s+(\d{1,2}):(\d{2})/);
    if (m2) {
      const nowDate = new Date(now + JST_OFFSET_MS);
      year = nowDate.getUTCFullYear();
      month = parseInt(m2[1], 10) - 1;
      day = parseInt(m2[2], 10);
      hour = parseInt(m2[3], 10);
      minute = parseInt(m2[4], 10);
    } else {
      return null;
    }
  }
  return Date.UTC(year, month, day, hour - 9, minute);
}

/**
 * 鮮度判定。本文取得時刻と modifiedTime の新しい方を使う。
 * @returns {{ fresh: boolean, reason: string|null, bodyTimeMs: number|null, modifiedMs: number }}
 */
export function determineFreshness(parsed, modifiedTime, now = Date.now()) {
  const bodyTimeMs = parsed.time ? parseJstTime(parsed.time, now) : null;
  const modifiedMs = new Date(modifiedTime).getTime();
  const validBody = bodyTimeMs != null && Number.isFinite(bodyTimeMs);
  const validModified = Number.isFinite(modifiedMs);

  if (!validModified) {
    return { fresh: false, reason: 'modifiedTime パース失敗', bodyTimeMs: null, modifiedMs: 0 };
  }
  const newest = Math.max(validBody ? bodyTimeMs : 0, modifiedMs);
  if (newest <= 0) {
    return { fresh: false, reason: 'ファイル無し', bodyTimeMs: null, modifiedMs };
  }
  // fetchResult が失敗を示す場合（鮮度に関わらず停止）
  // 「理由: なし」は取得成功の意味（PC側に失敗理由がない）なので成功扱い
  if (parsed.fetchResult && !/^(?:成功|ok|success|なし)$/i.test(parsed.fetchResult)) {
    const truncated = parsed.fetchResult.length > 120
      ? parsed.fetchResult.slice(0, 120) + '…'
      : parsed.fetchResult;
    return { fresh: false, reason: `PC側の取得失敗: ${truncated}`, bodyTimeMs, modifiedMs };
  }
  if (heartbeatFresh(newest, now, 75)) {
    return { fresh: true, reason: null, bodyTimeMs, modifiedMs };
  }
  return { fresh: false, reason: 'modifiedTime 古い（PC側書き手停止）', bodyTimeMs, modifiedMs };
}

/**
 * fleet-mail で当該PCへ再収集を依頼。
 * @returns {{ ok: boolean, reason: string }}
 */
export async function sendFleetMailRequest(pc, { dryRun = false, fetchImpl = globalThis.fetch } = {}) {
  const home = os.homedir();
  const envFile = path.join(home, '.claude', 'fleet-sheet.env');
  let config;
  try {
    config = parseEnvText(fs.readFileSync(envFile, 'utf8'));
  } catch (error) {
    return { ok: false, reason: `fleet-sheet.env 読み取り失敗: ${error.message}` };
  }
  if (!config.FLEET_SHEET_URL || !config.FLEET_SHEET_TOKEN) {
    return { ok: false, reason: 'fleet-sheet.env に FLEET_SHEET_URL または FLEET_SHEET_TOKEN が未設定' };
  }
  if (dryRun) return { ok: true, reason: 'dry-run のため未送信' };
  try {
    const mod = await import('./fleet-mail.mjs');
    const request = mod.createClient({ url: config.FLEET_SHEET_URL, token: config.FLEET_SHEET_TOKEN, fetchImpl });
    const id = mod.mailId();
    const payload = {
      id, from: '000', to: pc, messageKind: 'prompt',
      body: `node tools/cc-usage-self-collect.mjs --pc ${pc} --force`,
      why: `[作業依頼] usage-board: ${pc} の使用率再収集`,
      auto: false, hop: 0, priority: 'normal',
      expiresAt: new Date(Date.now() + 6 * 3600_000).toISOString(),
    };
    const result = await request('mail-send', payload);
    if (result?.ok !== true) return { ok: false, reason: `fleet-mail 送信失敗: ${JSON.stringify(result)}` };
    return { ok: true, reason: `fleet-mail 送信済み（id=${id}）` };
  } catch (error) {
    return { ok: false, reason: `fleet-mail 送信例外: ${error.message}` };
  }
}

/** 重複防止状態を読み込む。*/
export function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

/** 重複防止状態を保存する。*/
export function saveState(state, { dryRun = false } = {}) {
  if (dryRun) return;
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

/** Drive 上のフォルダにファイルをアップロード（同名があれば上書き）。*/
export async function uploadToDriveFolder(token, content, folderId, fileName, driveApiFn = driveApi) {
  // 既存ファイルを検索
  const searchParams = new URLSearchParams({
    q: `'${folderId}' in parents and name = '${fileName.replace(/'/g, "\\'")}' and trashed = false`,
    fields: 'files(id)', pageSize: '10',
  });
  const searchRes = await driveApiFn(token, `https://www.googleapis.com/drive/v3/files?${searchParams}`);
  const searchJson = await searchRes.json();
  const existingId = (searchJson.files || [])[0]?.id || null;

  const boundary = `ub-${Date.now().toString(36)}`;
  const metadata = { name: fileName, parents: [folderId], mimeType: 'text/markdown' };
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n`
  );
  const body = Buffer.concat([head, Buffer.from(content, 'utf8'), Buffer.from(`\r\n--${boundary}--`)]);
  const url = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart&supportsAllDrives=true`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true`;
  const res = await driveApiFn(token, url, {
    method: existingId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const json = await res.json();
  return { id: json.id, created: !existingId, updated: !!existingId };
}

/**
 * グロボ依頼を Drive フォルダ（ふわ引き取り要置き場）に作成。
 * 書式は order-pickup-watch.mjs の引き取り要と同じ。
 */
export async function recordGroboRequest(pc, now = Date.now(), { token, modifiedTime, dryRun = false } = {}) {
  if (dryRun) return;
  if (!token) {
    token = await getDriveToken({ impersonate: 'seisaku-team@orgiast.jp' });
  }
  const d = new Date(now + JST_OFFSET_MS);
  const pad = n => String(n).padStart(2, '0');
  const dateStr = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
  const fileName = `order-pickup-usage-${pc}-${dateStr}.md`;
  const modifiedStr = modifiedTime ? jstFormat(new Date(modifiedTime).getTime()) : '不明';
  const content = [
    `# ふわ引き取り要: usage-${pc}`,
    '',
    `PC: ${pc}`,
    `理由: usage-${pc}.md が ${modifiedStr} から更新なし（75分超）`,
    `依頼: グロボで ${pc} の Claude Code の使用量画面（設定→使用量）を確認し、週間%・5時間%・リセット時刻を usage-board へ返す。または ${pc} のポーラー／OrgiastCcUsageSelfCollect${pc} タスクを再起動`,
    '',
  ].join('\n');
  return uploadToDriveFolder(token, content, GROBO_FOLDER_ID, fileName);
}

/** Drive の usage-board.md のファイルIDを検索。無ければ null。*/
async function findDriveBoardFile(token, driveApiFn = driveApi) {
  const params = new URLSearchParams({
    q: `'${FOLDER_ID}' in parents and name = 'usage-board.md' and trashed = false`,
    fields: 'files(id)', pageSize: '10',
  });
  const res = await driveApiFn(token, `https://www.googleapis.com/drive/v3/files?${params}`);
  const json = await res.json();
  const files = json.files || [];
  return files.length > 0 ? files[0].id : null;
}

/** 文字列コンテンツを Drive にアップロード。同名があれば上書き、無ければ新規作成。*/
export async function uploadTextToDrive(token, content, folderId, fileName, driveApiFn = driveApi) {
  const existingId = await findDriveBoardFile(token, driveApiFn);
  const boundary = `ub-${Date.now().toString(36)}`;
  // PATCH 更新時は parents を含めない（Drive API が拒否する）
  const metadata = existingId ? { name: fileName, mimeType: 'text/markdown' } : { name: fileName, parents: [folderId], mimeType: 'text/markdown' };
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n`
  );
  const body = Buffer.concat([head, Buffer.from(content, 'utf8'), Buffer.from(`\r\n--${boundary}--`)]);
  const url = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart&supportsAllDrives=true`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true`;
  const res = await driveApiFn(token, url, {
    method: existingId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const json = await res.json();
  return { id: json.id, created: !existingId, updated: !!existingId };
}

/**
 * Fallback を起動して結果文字列を構築する。
 * @returns {Promise<string>}
 */
/**
 * Fallback を起動して結果文字列を構築する。
 * @returns {Promise<{action: string, etaMs: number|null}>}
 */
async function runFallbacks(entry, { dryRun, sendMailImpl, recordGroboImpl, now, token, modifiedTime }) {
  if (dryRun) return { action: 'dry-run のため起動しません', etaMs: null };

  // 重複防止: 同じPCへの依頼は120分に1回まで
  const state = loadState();
  const last = state[entry.pc];
  if (last && now() - last.lastStartedAt < DEDUP_MS) {
    const prevTime = jstShort(last.lastStartedAt);
    const prevResult = last.lastResult || '不明';
    // 見込み: 前回起動時刻+60分（過ぎていれば 次回起動時刻=前回起動時刻+120分）
    const etaMs = last.lastStartedAt + 60 * 60 * 1000 > now()
      ? last.lastStartedAt + 60 * 60 * 1000
      : last.lastStartedAt + DEDUP_MS;
    return { action: `${prevTime} 起動済み（${prevResult}）`, etaMs };
  }

  const parts = [];
  for (const fb of entry.fallbacks) {
    if (fb === 'fleet-mail') {
      const r = await sendMailImpl(entry.pc, { dryRun });
      parts.push(`${fb}: ${r.ok ? '送信済み' : r.reason}`);
    } else if (fb === 'grobo-screen') {
      await recordGroboImpl(entry.pc, now(), { token, modifiedTime, dryRun });
      parts.push('grobo-screen: 記録済み');
    } else {
      parts.push(`${fb}: 未対応`);
    }
  }
  const result = parts.join('・');

  // 状態保存
  state[entry.pc] = { lastStartedAt: now(), lastResult: result };
  saveState(state, { dryRun });

  return { action: result, etaMs: null };
}

/**
 * Drive 読み取りを1回再試行する。
 * @returns {{ ok: boolean, files?: Array, body?: string, error?: string, modifiedTime?: string }}
 */
async function readWithRetry(token, pc, api, now) {
  // 初回
  try {
    const searchResult = await searchDriveFiles(token, FOLDER_ID, `usage-${pc}.md`, api);
    if (searchResult.files.length === 0) {
      return { ok: false, error: 'ファイル無し' };
    }
    const body = await readDriveFileContent(token, searchResult.files[0].id, api);
    return { ok: true, files: searchResult.files, body, modifiedTime: searchResult.files[0].modifiedTime };
  } catch (error) {
    // 1回再試行
    try {
      const searchResult = await searchDriveFiles(token, FOLDER_ID, `usage-${pc}.md`, api);
      if (searchResult.files.length === 0) {
        return { ok: false, error: 'ファイル無し' };
      }
      const body = await readDriveFileContent(token, searchResult.files[0].id, api);
      return { ok: true, files: searchResult.files, body, modifiedTime: searchResult.files[0].modifiedTime };
    } catch (retryError) {
      return { ok: false, error: `再試行1回失敗→次回 ${jstShort(now() + RETRY_AFTER_MS)} に再取得・ふわのDWD経路で直接読める` };
    }
  }
}

/**
 * 見込み時刻が過去にならないよう、現在時刻+30分以上を保証する。
 * @param {number|null} etaMs
 * @param {number} nowMs
 * @param {number} [defaultMin=60]
 * @returns {number}
 */
export function futureEta(etaMs, nowMs, defaultMin = 60) {
  const minFuture = nowMs + 30 * MINUTE;
  if (etaMs && Number.isFinite(etaMs) && etaMs > nowMs) return Math.max(etaMs, minFuture);
  return nowMs + defaultMin * MINUTE;
}

export async function run(args = process.argv.slice(2), {
  fetchImpl = globalThis.fetch,
  now = Date.now,
  sendMailImpl = sendFleetMailRequest,
  recordGroboImpl = recordGroboRequest,
  mockPcs = null,
  driveApiImpl = null,
  gitHeartbeatImpl = pc => fetchHeartbeatForPC(pc, REPO_ROOT),
} = {}) {
  const dryRun = args.includes('--dry-run');
  const pcs = mockPcs || loadConfig();
  const token = await getDriveToken({ impersonate: 'seisaku-team@orgiast.jp', fetchImpl });
  const api = driveApiImpl || driveApi;

  const rows = [];
  const errors = [];

  for (const entry of pcs) {
    const pc = entry.pc;
    const nowMs = now();

    // 1) Drive 検索＋読み取り（再試行付き）
    const readResult = await readWithRetry(token, pc, api, now);

    // Drive データ解析
    let driveFresh = false;
    let driveParsed = null;
    let driveFreshness = null;
    let driveBody = null;
    let driveDuplicates = 0;
    let driveFileOk = readResult.ok;

    if (readResult.ok) {
      driveBody = readResult.body;
      driveDuplicates = readResult.files.length > 1 ? readResult.files.length - 1 : 0;
      driveParsed = parseUsageContent(driveBody);
      driveFreshness = determineFreshness(driveParsed, readResult.modifiedTime, nowMs);
      if (driveFreshness.fresh && driveParsed.overall !== null && !driveParsed.overall.includes('?')) {
        driveFresh = true;
      }
    }

    // 2) GitHub 心拍をフォールバックとして取得
    let gitHubHeartbeat = null;
    try {
      gitHubHeartbeat = await gitHeartbeatImpl(pc);
    } catch {
      // git 操作失敗は無視
    }

    // 3) 判断
    // (a) Drive が新鮮 かつ 数値が取れている → Drive 経路
    if (driveFresh && driveParsed.overall !== null && !driveParsed.overall.includes('?')) {
      const timeMatch = driveParsed.time ? driveParsed.time.match(/(\d{1,2}):(\d{2})/) : null;
      const timeShort = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : '??:??';
      const overall = driveParsed.overall;
      const five = driveParsed.fiveHour ?? '?';
      let row = `当日値 週間${overall}%・5時間${five}%（取得 ${timeShort}・経路 Drive）`;
      if (driveDuplicates > 0) row += ` ※重複${driveDuplicates}件`;
      rows.push(row);
      continue;
    }

    // (b) Drive が新鮮でないが GitHub 心拍が新鮮
    if (gitHubHeartbeat && (nowMs - gitHubHeartbeat.at) <= STALE_MINUTES * MINUTE) {
      const timeShort = jstShort(gitHubHeartbeat.at);
      let row = `当日値 高い方の枠 ${gitHubHeartbeat.value}%（取得 ${timeShort}・経路 GitHub心拍・週間/5時間の内訳は Drive 経路の復旧待ち）`;
      if (gitHubHeartbeat.fetchFailed) row += ' ※git fetch 失敗（前回取得値を利用）';
      rows.push(row);
      continue;
    }

    // (c) 両方停止 → 停止行
    let stopReason;
    let actions;
    let eta;

    if (!driveFileOk) {
      // Drive が読めない
      if (readResult.error === 'ファイル無し') {
        stopReason = 'ファイル無し';
      } else {
        stopReason = `Drive 読み取り失敗（${readResult.error}）`;
        errors.push({ pc, error: readResult.error });
      }
    } else {
      // Drive は読めたが値が新鮮でない → Drive 側の理由を構築
      const driveReason = driveFreshness.reason;

      if (/PC側の取得失敗:/.test(driveReason) && /429/i.test(driveReason)) {
        // 429 処理
        let subReason = driveReason;
        const lastSuccess = findLastSuccessful(driveBody);
        if (lastSuccess) {
          const hhmm = lastSuccess.time.match(/\d{2}:\d{2}/)?.[0] || '';
          subReason += `（最後の実測 週間${lastSuccess.overall}%（${hhmm}））`;
        }

        if (hasConsecutive429(driveBody, now())) {
          // 2回連続 429（60分超）→ fallback 起動
          const fb = await runFallbacks(entry, { dryRun, sendMailImpl, recordGroboImpl, now, token, modifiedTime: readResult.modifiedTime });
          actions = fb.action;
          eta = jstShort(futureEta(fb.etaMs, nowMs));
        } else {
          // 単発429 → 自己取得継続
          const timeMatch = driveParsed.time ? driveParsed.time.match(/(\d{1,2}):(\d{2})/) : null;
          let nextTimeJst;
          if (timeMatch) {
            const timeMs = parseJstTime(driveParsed.time, nowMs);
            nextTimeJst = timeMs ? jstShort(Math.max(timeMs + 30 * MINUTE, nowMs + 30 * MINUTE)) : jstShort(nowMs + 30 * MINUTE);
          } else {
            nextTimeJst = jstShort(nowMs + 30 * MINUTE);
          }
          actions = `${pc}の自己取得（29分間隔・429再試行）が継続中。次回 ${nextTimeJst}`;
          eta = nextTimeJst;
        }
        stopReason = subReason;
      } else if (driveReason === 'modifiedTime 古い（PC側書き手停止）') {
        const lastTime = readResult.modifiedTime ? jstShort(new Date(readResult.modifiedTime).getTime()) : '??/?? ??:??';
        stopReason = `usage-${pc}.md が ${lastTime} から更新なし（PC側書き手停止）`;
        // order-backlog-state の心拍も古ければ追記
        try {
          const mod = await import('./order-pickup-watch.mjs');
          const hb = mod.loadHeartbeatState();
          const pcHb = hb?.pcs?.[pc];
          if (pcHb && !mod.heartbeatFresh(pcHb.lastBeatAt, nowMs, 75)) {
            stopReason += '・ポーラー心拍も停止';
          }
        } catch { /* 無視 */ }
        const fb = await runFallbacks(entry, { dryRun, sendMailImpl, recordGroboImpl, now, token, modifiedTime: readResult.modifiedTime });
        actions = fb.action;
        eta = jstShort(futureEta(fb.etaMs, nowMs));
      } else {
        // PC側の取得失敗 など
        let subReason = driveReason;
        if (subReason.startsWith('PC側の取得失敗:')) {
          const lastSuccess = findLastSuccessful(driveBody);
          if (lastSuccess) {
            const hhmm = lastSuccess.time.match(/\d{2}:\d{2}/)?.[0] || '';
            subReason += `（最後の実測 週間${lastSuccess.overall}%（${hhmm}））`;
          }
        }
        const fb = await runFallbacks(entry, { dryRun, sendMailImpl, recordGroboImpl, now, token, modifiedTime: readResult.modifiedTime });
        actions = fb.action;
        eta = jstShort(futureEta(fb.etaMs, nowMs));
        stopReason = subReason;
      }
    }

    // GitHub 側の情報を停止行原因に追加
    if (gitHubHeartbeat) {
      const hbTime = jstShort(gitHubHeartbeat.at);
      if ((nowMs - gitHubHeartbeat.at) <= 24 * 60 * 60 * 1000 && (nowMs - gitHubHeartbeat.at) > STALE_MINUTES * MINUTE) {
        // 当日内・75分超 → 最後の実測を併記
        stopReason += `（最後の実測 ${gitHubHeartbeat.value}%（${hbTime}・GitHub心拍））`;
      } else {
        const hbAge = Math.round((nowMs - gitHubHeartbeat.at) / 60000);
        stopReason += `・GitHub心拍は ${hbTime} から${hbAge}分更新なし`;
      }
    } else {
      stopReason += '・GitHub心拍は記録なし';
    }

    if (!actions) {
      // ファイル無しなどの場合、fallback 未実行
      const fb = await runFallbacks(entry, { dryRun, sendMailImpl, recordGroboImpl, now, token, modifiedTime: readResult.modifiedTime });
      actions = fb.action;
      eta = jstShort(futureEta(fb.etaMs, nowMs));
    }

    rows.push(`停止: ${stopReason} ／ 復旧アクション: ${actions} ／ 見込み: ${eta}`);
  }

  // 行形式検証
  for (const row of rows) {
    if (/^停止:/.test(row)) {
      const parts = row.split(' ／ ');
      if (parts.length !== 3) throw new Error(`行形式不正（3セグメント必要）: ${row}`);
      if (!parts[0].replace(/^停止:\s*/, '').trim()) throw new Error(`原因が空: ${row}`);
      if (!parts[1].replace(/^復旧アクション:\s*/, '').trim()) throw new Error(`アクションが空: ${row}`);
      if (!parts[2].replace(/^見込み:\s*/, '').trim()) throw new Error(`見込みが空: ${row}`);
    }
    if (row === '未取得' || /^未取得\s/.test(row)) {
      throw new Error(`「未取得」単独の行は許可されません: ${row}`);
    }
  }

  // 要約
  const freshCount = rows.filter(r => r.startsWith('当日値')).length;
  const stopCount = rows.length - freshCount;

  // 表生成
  const timestamp = jstFormat(now());
  const lines = [
    `# 使用率ボード（${timestamp} JST）`,
    '',
    `当日値 ${freshCount}台 / 停止 ${stopCount}台（原因と復旧アクションは各行）`,
    '',
    '| PC | 状態 |',
    '|----|------|',
  ];
  for (let i = 0; i < pcs.length; i++) {
    lines.push(`| ${pcs[i].pc} | ${rows[i]} |`);
  }
  if (errors.length > 0) {
    lines.push('', '### エラー');
    for (const e of errors) lines.push(`- ${e.pc}: ${e.error}`);
  }
  const markdown = lines.join('\n') + '\n';

  // ローカル書き出し
  fs.mkdirSync(MARKDOWN_DIR, { recursive: true });
  const localFile = dryRun ? 'usage-board.dryrun.md' : MARKDOWN_FILE;
  fs.writeFileSync(path.join(MARKDOWN_DIR, localFile), markdown, 'utf8');

  // Drive 書き出し（dry-run ではスキップ）
  let uploadResult = null;
  if (!dryRun) {
    uploadResult = await uploadTextToDrive(token, markdown, FOLDER_ID, MARKDOWN_FILE, api);
  }

  return { rows, errors, uploadResult };
}

async function main() {
  const result = await run(process.argv.slice(2));
  console.log(JSON.stringify({ rows: result.rows.length, errors: result.errors.length, upload: result.uploadResult }, null, 2));
}

if (isEntry(import.meta.url)) { main().catch(error => { console.error(`usage-board: ${error.message}`); process.exitCode = 1; }); }