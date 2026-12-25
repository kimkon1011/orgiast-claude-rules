#!/usr/bin/env node
// ラハイナ証憑フォルダ → 弥生スマート取引取込 CSV 自動作成
// 使い方: node tools/lahaina-receipt-intake.mjs [--dry-run] [--folder <id>] [--month YYYY-MM] [--json] [--state <path>] [--sample]
//
// やること:
//   1. Drive フォルダ「処理済み/ラハイナ」直下の PDF/JPG/PNG を列挙。
//   2. 台帳に未登録の fileId を Gemini vision で読み取り、台帳に追記。
//   3. 月別 CSV（弥生スマート取引取込形式・CP932）を Drive「弥生取込CSV」に作る。
//   4. 結果 JSON を標準出力。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { getDriveToken } from './lib/drive-auth.mjs';
import { downloadFileContent, findOrCreateFolder, findByTitle } from './lib/drive-files.mjs';
import { createSheetsClient } from './lib/sheets-dwd.mjs';
import { parseEnvText } from './env-kv.mjs';
import { isEntry } from './is-entry.mjs';

// ─── 定数 ───────────────────────────────────────────
export const DEFAULT_FOLDER = '1KQiJAFatNi_HqScGx6WiBoBLuFa2q8DH'; // 処理済み/ラハイナ
export const CSV_FOLDER_NAME = '弥生取込CSV';
export const SHEET_NAME = 'ラハイナ証憑台帳';
export const SHEET_TAB = '台帳';
export const SCOPE = 'https://www.googleapis.com/auth/drive';
export const SHEET_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
export const STATE_DEFAULT = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'orgiast', 'lahaina-receipt-intake-state.json');
export const MAX_RETRY = 3;
export const CSV_MAX_BYTES = 200 * 1024;
export const TARGET_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

// ─── 台帳カラム ─────────────────────────────────────
export const LEDGER_HEADER = [
  '受付日時(JST)', 'fileId', 'ファイル名', 'Driveリンク', '入れた人',
  '書類種別', '取引日', '支払先', '税込金額', '10%対象額', '8%対象額',
  '登録番号', '摘要', '推定科目', '信頼度', '状態', 'CSV月', '弥生取込', 'md5',
];

// ─── CP932 変換 ─────────────────────────────────────
let cp932Map = null;
function buildCp932Map() {
  if (cp932Map) return cp932Map;
  const map = new Map();
  // Single byte: 0x00-0x7F (ASCII)
  for (let b = 0; b <= 0x7f; b++) {
    const ch = Buffer.from([b]).toString('ascii');
    map.set(ch, [b]);
  }
  // Single byte: 0xA1-0xDF (half-width katakana in Shift_JIS)
  const dec = new TextDecoder('shift_jis');
  for (let b = 0xa1; b <= 0xdf; b++) {
    const buf = Buffer.from([b]);
    const ch = dec.decode(buf);
    if (ch && ch !== '�') map.set(ch, [b]);
  }
  // Double byte: lead byte 0x81-0x9F, 0xE0-0xFC
  for (let lead = 0x81; lead <= 0x9f; lead++) {
    for (let trail = 0x40; trail <= 0xfc; trail++) {
      if (trail === 0x7f) continue;
      const buf = Buffer.from([lead, trail]);
      const ch = dec.decode(buf);
      if ([...ch].length === 1 && ch !== '�' && !map.has(ch)) map.set(ch, [lead, trail]);
    }
  }
  for (let lead = 0xe0; lead <= 0xfc; lead++) {
    for (let trail = 0x40; trail <= 0xfc; trail++) {
      if (trail === 0x7f) continue;
      const buf = Buffer.from([lead, trail]);
      const ch = dec.decode(buf);
      if ([...ch].length === 1 && ch !== '�' && !map.has(ch)) map.set(ch, [lead, trail]);
    }
  }
  cp932Map = map;
  return map;
}

export function toCp932(text) {
  const map = buildCp932Map();
  const parts = [];
  for (const ch of String(text)) {
    const bytes = map.get(ch);
    if (bytes) {
      parts.push(...bytes);
    } else {
      // Try normalization (全角→半角など簡易フォールバック)
      let normalized = ch.normalize('NFKC');
      if (normalized !== ch) {
        const nb = map.get(normalized);
        if (nb) { parts.push(...nb); continue; }
      }
      parts.push(0x3f); // '?'
    }
  }
  return Buffer.from(parts);
}

export function trimCp932(text, maxBytes) {
  const buf = toCp932(text);
  if (buf.length <= maxBytes) return buf;
  // Trim by character
  const map = buildCp932Map();
  const chars = [...String(text)];
  const parts = [];
  let len = 0;
  for (const ch of chars) {
    const bytes = map.get(ch) || [0x3f];
    if (len + bytes.length > maxBytes) break;
    parts.push(...bytes);
    len += bytes.length;
  }
  return Buffer.from(parts);
}

// ─── CSV 生成 ───────────────────────────────────────
export function csvEscape(value) {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\r') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function csvRow(values) {
  return values.map(csvEscape).join(',') + '\r\n';
}

export function formatCsvDate(dateStr) {
  if (!dateStr) return '';
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${parseInt(m[1])}/${parseInt(m[2])}/${parseInt(m[3])}`;
}

export function formatSummary(account, payee, description) {
  const parts = [account, payee, description].filter(Boolean);
  const text = parts.join(' ');
  return [...text].slice(0, 80).join('');
}

export function formatPayee(name, maxBytes = 15) {
  return [...(name || '')].slice(0, maxBytes).join('');
}

export function generateCsvRows(ledgerRows) {
  const rows = [];
  for (const r of ledgerRows) {
    if (r.状態 !== 'CSV化済') continue;
    const amount = Number(r.税込金額);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const has8 = Number(r['8%対象額']) > 0;
    const has10 = Number(r['10%対象額']) > 0 || (!has8 && amount > 0);
    const summary = formatSummary(r.推定科目, r.支払先, r.摘要);
    const payee = formatPayee(r.支払先, 15);
    const invoiceType = r.登録番号 ? '適格' : '区分記載';

    if (has8 && has10) {
      // Split into 2 rows
      const amt8 = Number(r['8%対象額']) || 0;
      const amt10 = Number(r['10%対象額']) || (amount - amt8);
      rows.push({
        date: formatCsvDate(r.取引日),
        deposit: '',
        withdrawal: amt8,
        summary: summary,
        taxRate: '※',
        department: '',
        invoiceType: invoiceType,
        payee: payee,
      });
      rows.push({
        date: formatCsvDate(r.取引日),
        deposit: '',
        withdrawal: amt10,
        summary: summary,
        taxRate: '',
        department: '',
        invoiceType: invoiceType,
        payee: payee,
      });
    } else {
      rows.push({
        date: formatCsvDate(r.取引日),
        deposit: '',
        withdrawal: amount,
        summary: summary,
        taxRate: has8 ? '※' : '',
        department: '',
        invoiceType: invoiceType,
        payee: payee,
      });
    }
  }
  return rows;
}

export function generateCsv(ledgerRows, month) {
  const filtered = ledgerRows.filter(r => {
    if (r.状態 !== 'CSV化済') return false;
    if (!month) return true;
    return r.CSV月 === month || (!r.CSV月 && r.取引日?.startsWith(month));
  });
  const csvRows = generateCsvRows(filtered);
  if (!csvRows.length) return null;

  const header = csvRow(['日付', '入金', '出金', '摘要', '軽減税率', '部門', '請求書区分', '取引先名']);
  const body = csvRows.map(r => csvRow([
    r.date, r.deposit, String(r.withdrawal),
    r.summary, r.taxRate, r.department,
    r.invoiceType, r.payee,
  ]));

  const parts = [];
  const headerBytes = toCp932(header);
  let chunks = [headerBytes]; let size = headerBytes.length;
  for (const line of body) {
    const bytes = toCp932(line);
    if (size + bytes.length > CSV_MAX_BYTES && chunks.length > 1) {
      parts.push(Buffer.concat(chunks)); chunks = [headerBytes]; size = headerBytes.length;
    }
    chunks.push(bytes); size += bytes.length;
  }
  if (chunks.length > 1) parts.push(Buffer.concat(chunks));
  return parts.map((content, i) => ({ content, name: `ラハイナ_スマート取引取込_${month}${i > 0 ? `_part${i + 1}` : ''}.csv` }));
}

// ─── Gemini vision ──────────────────────────────────
export function readGeminiKey(home = os.homedir()) {
  let key = process.env.GEMINI_API_KEY;
  for (const file of [path.join(home, '.gemini', '.env'), path.join(home, '.claude', 'gemini.env')]) {
    if (key) break;
    try { key = parseEnvText(fs.readFileSync(file, 'utf8')).GEMINI_API_KEY; } catch { /* optional */ }
  }
  return key || null;
}

export const EXTRACT_PROMPT = `あなたは日本の領収書・レシート・請求書の読み取り専門家です。
画像またはPDFから以下の情報をJSONで抽出してください。

ルール:
- 金額は税込の整数円（消費税を含む総額）。数字が読めない・曖昧な場合は null。
- 日付は YYYY-MM-DD 形式。読めない場合は null。
- 税率が不明な場合は10%扱い。
- T+13桁の適格請求書登録番号が記載されていれば必ず抽出する。無ければ空文字。
- 摘要は40字以内。但し書き・品目を簡潔に。
- 推定勘定科目は「消耗品費」「旅費交通費」「通信費」「水道光熱費」「仕入高」「修繕費」「支払手数料」「接待交際費」「会議費」「雑費」のどれか。
- 信頼度は high(全て確実)/medium(一部推測)/low(多くの情報が不確か) のどれか。
- 書類種別は「レシート」「領収書」「請求書」「その他」のどれか。
- 取引日が読めない場合、書類に記載された最も関連する日付を使ってください。
- 税率別の対象額（tax10Percent・tax8Percent）は、その税率が適用される税込金額の合計であり、消費税額ではない。記載がなければ税込金額から推測して記入。

出力は以下のJSONのみ。余計な説明は不要。
{
  "documentType": "レシート",
  "transactionDate": "2024-01-15",
  "payee": "株式会社サンプル",
  "amount": 1100,
  "tax10Percent": 1100,
  "tax8Percent": 0,
  "invoiceRegNumber": "T1234567890123",
  "description": "文房具購入",
  "estimatedAccount": "消耗品費",
  "confidence": "high"
}`;

export async function extractReceiptViaGemini(buffer, mimeType, { fetchImpl = globalThis.fetch, home = os.homedir(), signal } = {}) {
  const key = readGeminiKey(home);
  if (!key) throw new Error('Gemini API key not found');

  const model = 'gemini-3.6-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const inlineMime = mimeType === 'application/pdf' ? 'application/pdf' : (mimeType || 'image/jpeg');
  const body = {
    contents: [{
      parts: [
        { text: EXTRACT_PROMPT },
        { inline_data: { mime_type: inlineMime, data: buffer.toString('base64') } },
      ],
    }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
    },
  };

  let res;
  try { res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal || AbortSignal.timeout(60000),
  }); } catch { const error = new Error('Gemini network error'); error.fallback = true; throw error; }

  if (!res.ok) {
    const error = new Error(`Gemini API HTTP ${res.status}`);
    error.fallback = [402, 403, 429].includes(res.status) || res.status >= 500;
    throw error;
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
  if (!text?.trim()) throw new Error('Gemini returned empty response');

  // Parse JSON from response
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return normalizeExtraction({});
  try { return normalizeExtraction(JSON.parse(jsonMatch[0])); } catch { return normalizeExtraction({}); }
}

export async function extractReceiptWithFallback(buffer, mimeType, options = {}) {
  try {
    return { ...await extractReceiptViaGemini(buffer, mimeType, options), ocrProvider: 'gemini' };
  } catch (error) {
    if (!error.fallback) throw error;
    const home = options.home || process.env.ORGIAST_HOME || os.homedir();
    let key = process.env.OPENROUTER_API_KEY;
    if (!key) {
      try { key = parseEnvText(fs.readFileSync(path.join(home, '.claude', 'openrouter.env'), 'utf8')).OPENROUTER_API_KEY; } catch { /* optional */ }
    }
    if (!key) throw new Error('OpenRouter API key not found');
    const dataUrl = `data:${mimeType || 'image/jpeg'};base64,${buffer.toString('base64')}`;
    const attachment = mimeType === 'application/pdf'
      ? { type: 'file', file: { filename: options.filename || 'receipt.pdf', file_data: dataUrl } }
      : { type: 'image_url', image_url: { url: dataUrl } };
    let response;
    try {
      response = await (options.fetchImpl || globalThis.fetch)('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: process.env.LAHAINA_OCR_OPENROUTER_MODEL || 'google/gemini-3.8-flash', messages: [{ role: 'user', content: [{ type: 'text', text: EXTRACT_PROMPT }, attachment] }], temperature: 0.1, max_tokens: 1024 }),
        signal: options.signal || AbortSignal.timeout(60000),
      });
    } catch { throw new Error('OpenRouter network error'); }
    if (!response.ok) throw new Error(`OpenRouter API HTTP ${response.status}`);
    let data;
    try { data = await response.json(); } catch { throw new Error('OpenRouter invalid response'); }
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('OpenRouter returned empty response');
    const match = text.match(/\{[\s\S]*\}/);
    let raw = {};
    try { if (match) raw = JSON.parse(match[0]); } catch { /* review incomplete extraction */ }
    return { ...normalizeExtraction(raw), ocrProvider: 'openrouter' };
  }
}

export function normalizeExtraction(raw) {
  const result = {
    documentType: ['レシート', '領収書', '請求書', 'その他'].includes(raw.documentType) ? raw.documentType : 'その他',
    transactionDate: typeof raw.transactionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.transactionDate) ? raw.transactionDate : null,
    payee: String(raw.payee || '').trim() || null,
    amount: Number.isFinite(raw.amount) && raw.amount >= 0 ? Math.round(raw.amount) : null,
    tax10Percent: Number.isFinite(raw.tax10Percent) && raw.tax10Percent >= 0 ? Math.round(raw.tax10Percent) : null,
    tax8Percent: Number.isFinite(raw.tax8Percent) && raw.tax8Percent >= 0 ? Math.round(raw.tax8Percent) : null,
    invoiceRegNumber: typeof raw.invoiceRegNumber === 'string' && /^T\d{13}$/.test(raw.invoiceRegNumber) ? raw.invoiceRegNumber : '',
    description: String(raw.description || '').slice(0, 40).trim(),
    estimatedAccount: ['消耗品費', '旅費交通費', '通信費', '水道光熱費', '仕入高', '修繕費', '支払手数料', '接待交際費', '会議費', '雑費'].includes(raw.estimatedAccount) ? raw.estimatedAccount : '雑費',
    confidence: ['high', 'medium', 'low'].includes(raw.confidence) ? raw.confidence : 'low',
  };
  const positive10 = result.tax10Percent > 0;
  const positive8 = result.tax8Percent > 0;
  if (result.amount !== null && Math.abs((result.tax10Percent ?? 0) + (result.tax8Percent ?? 0) - result.amount) > 2) {
    if (positive10 && positive8) result.taxAmountsMismatch = true;
    else if (positive10) result.tax10Percent = result.amount;
    else if (positive8) result.tax8Percent = result.amount;
  }
  return result;
}

export function needsReview(extracted) {
  return !extracted.transactionDate || !extracted.amount || !extracted.payee || !!extracted.taxAmountsMismatch;
}

// ─── 状態管理 ───────────────────────────────────────
export function loadState(stateFile) {
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : { retries: {} };
  } catch {
    return { retries: {} };
  }
}

export function saveState(state, stateFile) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

export async function listReceiptFiles(token, parentId, { fetchImpl = globalThis.fetch } = {}) {
  const files = [], seen = new Set(); let pageToken;
  do {
    const params = new URLSearchParams({ q: "'" + parentId.replace(/'/g, "\\'") + "' in parents and trashed=false", fields: 'nextPageToken,files(id,name,mimeType,md5Checksum,createdTime,modifiedTime,webViewLink,lastModifyingUser(displayName,emailAddress),trashed)', pageSize: '1000' });
    if (pageToken) params.set('pageToken', pageToken);
    const response = await fetchImpl('https://www.googleapis.com/drive/v3/files?' + params, { headers: { Authorization: 'Bearer ' + token } });
    if (!response.ok) throw new Error('Drive list: HTTP ' + response.status + ' ' + await response.text());
    const data = await response.json(); if (!Array.isArray(data.files)) throw new Error('Drive file listing failed');
    files.push(...data.files.filter(f => !f.trashed && f.mimeType !== 'application/vnd.google-apps.folder' && f.name !== CSV_FOLDER_NAME && f.name !== SHEET_NAME));
    pageToken = data.nextPageToken; if (pageToken && seen.has(pageToken)) throw new Error('Drive file listing repeated a page token'); seen.add(pageToken);
  } while (pageToken); return files;
}
export async function uploadCsv(token, { fileId, name, parentId, content, fetchImpl = globalThis.fetch }) {
  if (!Buffer.isBuffer(content)) throw new TypeError('CSV content must be a Buffer');
  const boundary = 'lahaina-receipt-multipart-boundary';
  const metadata = fileId ? { mimeType: 'text/csv' } : { name, parents: [parentId], mimeType: 'text/csv' };
  const body = Buffer.concat([Buffer.from('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: text/csv\r\n\r\n'), content, Buffer.from('\r\n--' + boundary + '--\r\n')]);
  const response = await fetchImpl('https://www.googleapis.com/upload/drive/v3/files' + (fileId ? '/' + encodeURIComponent(fileId) : '') + '?uploadType=multipart&fields=id', { method: fileId ? 'PATCH' : 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=' + boundary }, body });
  if (!response.ok) throw new Error('Drive upload: HTTP ' + response.status + ' ' + await response.text()); const data = await response.json(); return { id: data.id || fileId };
}
export function csvMonths(rows, month = null) {
  return [...new Set(rows.filter(r => r.状態 === 'CSV化済').map(r => r.CSV月 || r.取引日?.slice(0, 7)).filter(m => /^\d{4}-\d{2}$/.test(m || '')))].filter(m => !month || m === month).sort();
}

// ─── 台帳 ───────────────────────────────────────────
export async function ensureLedger(token, parentId, { sheetsClient, fetchImpl = globalThis.fetch } = {}) {
  const client = sheetsClient || createSheetsClient();
  // Find the sheet file by name in the parent folder
  const existing = await findByTitle(token, SHEET_NAME, parentId);
  if (existing.length > 0) {
    // Use the first found sheet
    const sheetId = existing[0].id;
    await client.ensure(sheetId, SHEET_TAB, LEDGER_HEADER);
    return sheetId;
  }
  // Create new sheet
  const response = await fetchImpl('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: SHEET_NAME, parents: [parentId], mimeType: 'application/vnd.google-apps.spreadsheet' }) });
  if (!response.ok) throw new Error('台帳作成: HTTP ' + response.status + ' ' + await response.text());
  const created = await response.json();
  await client.ensure(created.id, SHEET_TAB, LEDGER_HEADER);
  return created.id;
}

export async function readLedger(sheetId, { sheetsClient } = {}) {
  const client = sheetsClient || createSheetsClient();
  const rows = await client.get(sheetId, `${SHEET_TAB}!A:S`);
  if (!rows.length) return [];
  // First row is header
  const header = rows[0];
  return rows.slice(1).map(row => {
    const obj = {};
    header.forEach((col, i) => { obj[col] = row[i] ?? ''; });
    return obj;
  });
}

export async function appendToLedger(sheetId, row, { sheetsClient } = {}) {
  const client = sheetsClient || createSheetsClient();
  const values = LEDGER_HEADER.map(col => row[col] ?? '');
  await client.append(sheetId, `${SHEET_TAB}!A:S`, [values]);
}

// ─── メイン処理 ─────────────────────────────────────
export async function main({
  dryRun = false,
  folderId = DEFAULT_FOLDER,
  month = null,
  json = false,
  statePath = STATE_DEFAULT,
  sample = false,
  fetchImpl = globalThis.fetch,
  deps = {},
} = {}) {
  const { tokenFn = getDriveToken, listFn = listReceiptFiles, sheetClientFn = createSheetsClient, ensureFn = ensureLedger, readFn = readLedger, appendFn = appendToLedger, downloadFn = downloadFileContent, extractFn = extractReceiptWithFallback, folderFn = findOrCreateFolder, findFn = findByTitle, uploadFn = uploadCsv } = deps;
  const state = loadState(statePath);
  const result = { processed: 0, skipped: 0, needsReview: 0, duplicates: 0, csvFiles: [], errors: [], ocrResults: [] };

  // Auth
  const token = await tokenFn({ scope: SCOPE, fetchImpl });

  // List files in folder (exclude CSV subfolder)
  const files = await listFn(token, folderId, { fetchImpl });

  // Get or create ledger
  const sheetsClient = sheetClientFn();
  let ledgerSheetId;
  let ledgerRows = [];
  try {
    ledgerSheetId = dryRun ? (await findFn(token, SHEET_NAME, folderId))[0]?.id : await ensureFn(token, folderId, { sheetsClient, fetchImpl });
    if (ledgerSheetId) ledgerRows = await readFn(ledgerSheetId, { sheetsClient });
  } catch (e) {
    result.errors.push(`台帳: ${e.message}`);
    if (json) { console.log(JSON.stringify(result, null, 2)); return result; }
    return result;
  }

  const existingFileIds = new Set(ledgerRows.map(r => r.fileId));
  const existingMd5s = new Set(ledgerRows.filter(r => r.md5).map(r => r.md5));

  // A dry run must never send documents to OCR or write to Drive/Sheets.
  if (dryRun) {
    result.planned = files.filter(f => !existingFileIds.has(f.id)).map(f => ({ fileId: f.id, name: f.name }));
    result.skipped = files.length - result.planned.length;
    if (json) console.log(JSON.stringify(result, null, 2));
    return result;
  }

  // Process each file
  for (const file of files) {
    if (existingFileIds.has(file.id)) {
      result.skipped++;
      continue;
    }

    try {
      if (!TARGET_MIMES.has(file.mimeType)) {
        const row = { '受付日時(JST)': new Date(Date.now() + 9 * 3600000).toISOString().replace('T', ' ').slice(0, 19), fileId: file.id, 'ファイル名': file.name, 'Driveリンク': file.webViewLink || '', '入れた人': file.lastModifyingUser?.displayName || file.lastModifyingUser?.emailAddress || '', '状態': '非対応', md5: file.md5Checksum || '' };
        await appendFn(ledgerSheetId, row, { sheetsClient }); ledgerRows.push(row); existingFileIds.add(file.id); if (row.md5) existingMd5s.add(row.md5); result.processed++; continue;
      }
      // Download file content
      const buffer = await downloadFn(token, file.id);

      // Check md5 for duplicates
      const crypto = await import('node:crypto');
      const md5 = crypto.createHash('md5').update(buffer).digest('hex');
      const isDuplicate = existingMd5s.has(md5);

      const uploadedBy = file.lastModifyingUser?.displayName || file.lastModifyingUser?.emailAddress || '';

      if (isDuplicate) {
        // Record as duplicate
        if (!dryRun) {
          const row = {};
          LEDGER_HEADER.forEach(col => { row[col] = ''; });
          const now = new Date(new Date().getTime() + 9 * 3600000).toISOString().replace('T', ' ').slice(0, 19);
          row['受付日時(JST)'] = now;
          row['fileId'] = file.id;
          row['ファイル名'] = file.name;
          row['Driveリンク'] = `https://drive.google.com/file/d/${file.id}/view`;
          row['入れた人'] = uploadedBy;
          row['書類種別'] = 'その他';
          row['状態'] = '重複の疑い';
          row['md5'] = md5;
          await appendFn(ledgerSheetId, row, { sheetsClient });
          ledgerRows.push(row);
          existingFileIds.add(file.id);
          existingMd5s.add(md5);
        }
        result.duplicates++;
        continue;
      }

      // Check retry count
      const retries = state.retries?.[file.id] || 0;
      if (retries >= MAX_RETRY) {
        // Record as OCR failure and skip
        if (!dryRun) {
          const row = {};
          LEDGER_HEADER.forEach(col => { row[col] = ''; });
          const now = new Date(new Date().getTime() + 9 * 3600000).toISOString().replace('T', ' ').slice(0, 19);
          row['受付日時(JST)'] = now;
          row['fileId'] = file.id;
          row['ファイル名'] = file.name;
          row['Driveリンク'] = `https://drive.google.com/file/d/${file.id}/view`;
          row['入れた人'] = uploadedBy;
          row['状態'] = 'OCR失敗';
          row['md5'] = md5;
          await appendFn(ledgerSheetId, row, { sheetsClient });
          ledgerRows.push(row);
          existingFileIds.add(file.id);
        }
        result.skipped++;
        continue;
      }

      // Extract with Gemini
      let extracted;
      try {
        extracted = await extractFn(buffer, file.mimeType, { fetchImpl, filename: file.name });
      } catch (e) {
        // Update retry count
        state.retries = state.retries || {};
        state.retries[file.id] = (state.retries[file.id] || 0) + 1;
        if (!dryRun) saveState(state, statePath);
        result.errors.push(`${file.name}: OCR error (retry ${state.retries[file.id]}/${MAX_RETRY}): ${e.message}`);
        if (state.retries[file.id] >= MAX_RETRY) {
          const row = { '受付日時(JST)': new Date(Date.now() + 9 * 3600000).toISOString().replace('T', ' ').slice(0, 19), fileId: file.id, 'ファイル名': file.name, 'Driveリンク': file.webViewLink || '', '入れた人': uploadedBy, '状態': 'OCR失敗', md5 };
          await appendFn(ledgerSheetId, row, { sheetsClient }); ledgerRows.push(row); existingFileIds.add(file.id); result.processed++;
        }
        continue;
      }

      if (extracted.ocrProvider) result.ocrResults.push({ fileId: file.id, ocrProvider: extracted.ocrProvider });

      // Determine status
      const status = needsReview(extracted) ? '要確認' : 'CSV化済';

      // Build row
      const now = new Date(new Date().getTime() + 9 * 3600000).toISOString().replace('T', ' ').slice(0, 19);
      const row = {
        '受付日時(JST)': now,
        'fileId': file.id,
        'ファイル名': file.name,
        'Driveリンク': `https://drive.google.com/file/d/${file.id}/view`,
        '入れた人': uploadedBy,
        '書類種別': extracted.documentType,
        '取引日': extracted.transactionDate || '',
        '支払先': extracted.payee || '',
        '税込金額': extracted.amount != null ? String(extracted.amount) : '',
        '10%対象額': extracted.tax10Percent != null ? String(extracted.tax10Percent) : '',
        '8%対象額': extracted.tax8Percent != null ? String(extracted.tax8Percent) : '',
        '登録番号': extracted.invoiceRegNumber || '',
        '摘要': extracted.description || '',
        '推定科目': extracted.estimatedAccount || '',
        '信頼度': extracted.confidence || '',
        '状態': status,
        'CSV月': status === 'CSV化済' ? extracted.transactionDate.slice(0, 7) : '',
        '弥生取込': '',
        'md5': md5,
      };

      if (!dryRun) {
        await appendFn(ledgerSheetId, row, { sheetsClient });
        ledgerRows.push(row);
        existingFileIds.add(file.id);
        existingMd5s.add(md5);
        // Clear retry on success
        if (state.retries?.[file.id]) {
          delete state.retries[file.id];
          saveState(state, statePath);
        }
      }

      result.processed++;
      if (status === '要確認') result.needsReview++;
    } catch (e) {
      result.errors.push(`${file.name}: ${e.message}`);
      if (json) console.log(JSON.stringify(result, null, 2));
      return result;
    }
  }

  // Generate and upload CSV
  if (!dryRun && ledgerRows.length > 0) {
    try {
      // Refresh ledger rows to include newly appended data
      ledgerRows = await readFn(ledgerSheetId, { sheetsClient });
      for (const targetMonth of csvMonths(ledgerRows, month)) {
      const csvParts = generateCsv(ledgerRows, targetMonth);
      if (csvParts) {
        // Find or create CSV subfolder
        const csvDir = await folderFn(token, CSV_FOLDER_NAME, folderId);
        for (const part of csvParts) {
          const existing = await findFn(token, part.name, csvDir.id);
          let fileId = existing.length > 0 ? existing[0].id : null;
          const uploaded = await uploadFn(token, { fileId, name: part.name, parentId: csvDir.id, content: part.content, fetchImpl });
          fileId = uploaded.id;
          result.csvFiles.push({ month: targetMonth, name: part.name, id: fileId, rows: ledgerRows.filter(r => r.CSV月 === targetMonth && r.状態 === 'CSV化済').length });
        }
      }
      }
    } catch (e) {
      result.errors.push(`CSV生成: ${e.message}`);
    }
  }

  if (json) {
    console.log(JSON.stringify(result, null, 2));
  }

  return result;
}

// ─── サンプル生成 ───────────────────────────────────
export async function generateSample({ outputDir = path.join(process.cwd(), 'tmp-sample'), month = '2024-01', json = false } = {}) {
  fs.mkdirSync(outputDir, { recursive: true });

  // Create mock ledger data
  const mockRows = [
    { 状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: '1100', '10%対象額': '100', '8%対象額': '0',
      推定科目: '消耗品費', 支払先: '株式会社サンプル', 摘要: '文房具購入', 登録番号: 'T1234567890123',
      CSV月: month },
    { 状態: 'CSV化済', 取引日: '2024-01-20', 税込金額: '550', '10%対象額': '0', '8%対象額': '50',
      推定科目: '仕入高', 支払先: '(株)テスト', 摘要: '仕入れ材料', 登録番号: '',
      CSV月: month },
    { 状態: 'CSV化済', 取引日: '2024-01-25', 税込金額: '3300', '10%対象額': '300', '8%対象額': '0',
      推定科目: '旅費交通費', 支払先: 'JR東日本', 摘要: '新幹線代', 登録番号: '',
      CSV月: month },
    { 状態: 'CSV化済', 取引日: '2024-01-31', 税込金額: '2200', '10%対象額': '200', '8%対象額': '0',
      推定科目: '接待交際費', 支払先: '料亭 よし乃', 摘要: '取引先接待', 登録番号: '',
      CSV月: month },
  ];

  const csvParts = generateCsv(mockRows, month);
  if (!csvParts) {
    console.log('CSV generation produced no output');
    return;
  }

  const files = [];
  for (const part of csvParts) {
    const filePath = path.join(outputDir, part.name);
    fs.writeFileSync(filePath, part.content);
    files.push(filePath);
  }

  // Also write a UTF-8 version for debugging
  const result = { files, outputDir, month, rowCount: mockRows.length, csvCount: csvParts.length };
  if (json) console.log(JSON.stringify(result, null, 2));
  return result;
}

// ─── CLI ────────────────────────────────────────────
if (isEntry(import.meta.url)) {
  const argv = process.argv.slice(2);
  const flag = (name) => argv.includes(name);
  const value = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback;
  };

  if (flag('--sample')) {
    const result = await generateSample({
      outputDir: value('--output', path.join(process.cwd(), 'tmp-sample')),
      month: value('--month', '2024-01'),
      json: flag('--json'),
    });
    process.exit(0);
  }

  try {
    await main({
      dryRun: flag('--dry-run'),
      folderId: value('--folder', DEFAULT_FOLDER),
      month: value('--month', null),
      json: flag('--json'),
      statePath: value('--state', STATE_DEFAULT),
      sample: flag('--sample'),
    });
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
