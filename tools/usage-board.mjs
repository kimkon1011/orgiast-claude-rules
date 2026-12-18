#!/usr/bin/env node
// usage-board.mjs — 全PCの使用率を Drive 上の usage-<PC>.md から収集し表を生成する。
// 停止したPCには fleet-mail で再収集を依頼し、結果を gb-reports/usage-board.md と Drive に書き込む。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getDriveToken, driveApi } from './lib/drive-auth.mjs';
import { parseEnvText } from './env-kv.mjs';
import { isEntry } from './is-entry.mjs';

const FOLDER_ID = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
const MARKDOWN_DIR = path.join(os.homedir(), 'gb-reports');
const MARKDOWN_FILE = 'usage-board.md';
const FALLBACK_REQUESTS_FILE = path.join(MARKDOWN_DIR, 'usage-fallback-requests.md');
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const FRESH_MS = 75 * 60 * 1000;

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

  return result;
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
  if (parsed.fetchResult && !/^(?:成功|ok|success)$/i.test(parsed.fetchResult)) {
    return { fresh: false, reason: `本文の取得結果が失敗（${parsed.fetchResult}）`, bodyTimeMs, modifiedMs };
  }
  const ageMs = now - newest;
  if (ageMs <= FRESH_MS) {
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

/** グロボ依頼を gb-reports/usage-fallback-requests.md に追記。*/
export function recordGroboRequest(pc, now = Date.now()) {
  fs.mkdirSync(MARKDOWN_DIR, { recursive: true });
  const line = `- [${jstFormat(now)}] ${pc}: 使用率再収集依頼（usage-board 検出停止）\n`;
  fs.appendFileSync(FALLBACK_REQUESTS_FILE, line, 'utf8');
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
 * Fallback を起動して結果文字列を構築する。
 * @returns {Promise<string>}
 */
async function runFallbacks(entry, { dryRun, sendMailImpl, recordGroboImpl, now }) {
  if (dryRun) return 'dry-run のため起動しません';
  const parts = [];
  for (const fb of entry.fallbacks) {
    if (fb === 'fleet-mail') {
      const r = await sendMailImpl(entry.pc, { dryRun });
      parts.push(`${fb}: ${r.ok ? '送信済み' : r.reason}`);
    } else if (fb === 'grobo-screen') {
      recordGroboImpl(entry.pc, now());
      parts.push('grobo-screen: 記録済み');
    } else {
      parts.push(`${fb}: 未対応`);
    }
  }
  return parts.join(' ／ ');
}

export async function run(args = process.argv.slice(2), {
  fetchImpl = globalThis.fetch,
  now = Date.now,
  sendMailImpl = sendFleetMailRequest,
  recordGroboImpl = recordGroboRequest,
  mockPcs = null,
  driveApiImpl = null,
} = {}) {
  const dryRun = args.includes('--dry-run');
  const pcs = mockPcs || loadConfig();
  const token = await getDriveToken({ impersonate: 'seisaku-team@orgiast.jp', fetchImpl });
  const api = driveApiImpl || driveApi;

  const rows = [];
  const errors = [];

  for (const entry of pcs) {
    const pc = entry.pc;

    // 1) Drive 検索
    let files, duplicates = 0;
    try {
      const result = await searchDriveFiles(token, FOLDER_ID, `usage-${pc}.md`, api);
      files = result.files;
      duplicates = result.duplicates;
    } catch (error) {
      rows.push(`停止: Drive 読み取り失敗（${error.message}） ／ 復旧アクション: （自動復旧なし） ／ 見込み: （エラー）`);
      errors.push({ pc, error: error.message });
      continue;
    }

    if (files.length === 0) {
      // 2a) ファイル無し → 停止
      const actions = await runFallbacks(entry, { dryRun, sendMailImpl, recordGroboImpl, now });
      const eta = jstShort(now() + 60 * 60 * 1000);
      rows.push(`停止: ファイル無し ／ 復旧アクション: ${actions} ／ 見込み: ${eta}`);
      continue;
    }

    // 2b) 内容読取り
    let body;
    try {
      body = await readDriveFileContent(token, files[0].id, api);
    } catch (error) {
      rows.push(`停止: Drive 読み取り失敗（${error.message}） ／ 復旧アクション: （自動復旧なし） ／ 見込み: （エラー）`);
      errors.push({ pc, error: `Drive 読み取り失敗: ${error.message}` });
      continue;
    }

    // 3) 解析
    const parsed = parseUsageContent(body);
    const { fresh, reason } = determineFreshness(parsed, files[0].modifiedTime, now());

    if (fresh) {
      // 4a) 当日値
      const overall = parsed.overall ?? '?';
      const five = parsed.fiveHour ?? '?';
      const timeMatch = parsed.time ? parsed.time.match(/(\d{1,2}):(\d{2})/) : null;
      const timeShort = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : '??:??';
      let row = `当日値 週間${overall}%・5時間${five}%（取得 ${timeShort}）`;
      if (duplicates > 0) row += ` ※重複${duplicates}件`;
      rows.push(row);
    } else {
      // 4b) 停止 → fallback
      const actions = await runFallbacks(entry, { dryRun, sendMailImpl, recordGroboImpl, now });
      const eta = jstShort(now() + 60 * 60 * 1000);
      rows.push(`停止: ${reason} ／ 復旧アクション: ${actions} ／ 見込み: ${eta}`);
    }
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

  // 表生成
  const timestamp = jstFormat(now());
  const lines = [
    `# 使用率ボード（${timestamp} JST）`,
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
  fs.writeFileSync(path.join(MARKDOWN_DIR, MARKDOWN_FILE), markdown, 'utf8');

  // Drive 書き出し
  const uploadResult = await uploadTextToDrive(token, markdown, FOLDER_ID, MARKDOWN_FILE, api);

  return { rows, errors, uploadResult };
}

async function main() {
  const result = await run(process.argv.slice(2));
  console.log(JSON.stringify({ rows: result.rows.length, errors: result.errors.length, upload: result.uploadResult }, null, 2));
}

if (isEntry(import.meta.url)) { main().catch(error => { console.error(`usage-board: ${error.message}`); process.exitCode = 1; }); }