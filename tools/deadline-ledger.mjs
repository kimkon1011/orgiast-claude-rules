#!/usr/bin/env node
import { ensureKimEditor } from './lib/kim-editor.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { getDriveToken } from './lib/drive-auth.mjs';
import { GWS_USER, gwsFetch } from './lib/gws-proxy.mjs';
import { createSheetsClient, quoteTab } from './lib/sheets-dwd.mjs';
import { parseSheetDate, jstDate, daysUntil, columnLetter } from './vehicle-inspection-watch.mjs';
import { isEntry } from './is-entry.mjs';
import { redactSecrets } from './redact-secrets.mjs';
import { AI_CALENDAR } from './lib/calendar-shared.mjs';
export { parseSheetDate, jstDate, daysUntil };
export const HEADERS = ['ID','件名','種別','会社','期限日','残日数','状態','担当','やること','根拠','出典','出典ID','検出日','最終通知日','通知回数','完了日','備考'];
export const FIELDS = ['id','title','kind','company','due','remainingDays','status','assignee','action','quote','source','sourceId','detectedAt','lastNotified','notifyCount','completedAt','notes'];
export const KINDS = ['車検','訴訟・法務','行政・消防','補助金・申請','契約更新','支払','回答・返信','提出','その他'];
export const STATUSES = ['未完了','完了'];
export const ARCHIVE_TAB = '完了アーカイブ';
// 2026-12-07 金さん決定: 状態は未完了／完了のみ。旧値は読み込み時に寄せる（書き戻しは新値）。
const LEGACY_DONE = ['完了','不要','見送り','売却済'];
export const normalizeStatus = status => LEGACY_DONE.includes(status) ? '完了' : '未完了';
export const DEFAULT_CONFIG = {
  sheetId: '', mailboxes: ['kim@orgiast.jp','seisaku-team@orgiast.jp'], driveUsers: ['kim@orgiast.jp','seisaku-team@orgiast.jp'],
  completionCheckLimit: 60, gmailDailyLimit: 400, driveDailyLimit: 150,
  lineSheets: ['1sCzmIvFmd2ZnDR2ZUMXmiIKjMJ21O9yMR6trY5e9JGo','1RRBNc_2Dvf5v0vdP2M7OHb6b9KhaNy9AoNo1MhZkUDI'],
  vehicleSheetId: '1mo8-hSCA-qDgblGBND-mjPEAF5fZ73etoz_mPeMZMLA', kimNames: ['kim','金','金功勇',''],
  // 正本の期限台帳（config/schedule-autopilot.json の ledgerSheetId と同じ）。他の台帳（各PCが作った写し）は
  // 同じ案件の予定を作らず、正本側の行へ寄せる。空にすると各台帳が独立に予定を作る。
  calendar: { enabled: false, calendarId: AI_CALENDAR, kimCalendarId: 'kim@orgiast.jp', canonicalSheetId: '1iR9gzpFZxPpNIlPLekkT9ls4YYJyhUmEio4sUU-5okQ' },
};
export const defaultHome = () => process.env.ORGIAST_HOME || os.homedir();
export const dataPath = (home, file) => path.join(home, '.claude/deadline-watch', file);
export const sheetUrl = config => `https://docs.google.com/spreadsheets/d/${config.sheetId}/edit`;
export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}
export function saveJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 }); fs.renameSync(temp, file); }
  finally { fs.rmSync(temp, { force: true }); }
}
export function loadConfig(home) {
  const saved = readJson(dataPath(home, 'config.json'), {});
  // 台帳からのカレンダー予定の自動生成は停止（2026-12-07 金さん決定）。保存済み設定で再開させない。
  return { ...DEFAULT_CONFIG, ...saved, calendar: { ...DEFAULT_CONFIG.calendar, ...saved.calendar, enabled: false } };
}
// All three tools share a local lock, including the candidate/ID allocation step.
// Preserve lock generations; exclusive claim files serialize stale takeovers.
export async function withLedgerLock(home, fn, { waitMs = 0, signal, pollMs = 250 } = {}) {
  const file = dataPath(home, '.lock'); fs.mkdirSync(path.dirname(file), { recursive: true });
  const until = Date.now() + waitMs;
  const owner = `${process.pid} ${randomUUID()}`;
  const alive = value => {
    const pid = Number(value.trim().split(/\s+/)[0]);
    if (pid === 0 && value.trim()) return false;
    if (!Number.isSafeInteger(pid) || pid <= 0) return true;
    try { process.kill(pid, 0); return true; }
    catch (e) { if (e.code === 'ESRCH') return false; throw e; }
  };
  const create = (name, value) => {
    try { fs.writeFileSync(name, value, { flag: 'wx', mode: 0o600 }); return true; }
    catch (e) { if (e.code === 'EEXIST') return false; throw e; }
  };
  const claim = snapshot => {
    let generation = snapshot;
    for (;;) {
      const name = dataPath(home, '.claim-' + createHash('sha256').update(generation).digest('hex'));
      if (create(name, owner)) return true;
      const previous = fs.readFileSync(name, 'utf8');
      if (alive(previous)) return false;
      generation = name + ':' + previous;
    }
  };
  for (;;) {
    signal?.throwIfAborted();
    if (create(file, owner)) break;
    const snapshot = fs.readFileSync(file, 'utf8');
    if (!alive(snapshot) && claim(snapshot) && fs.readFileSync(file, 'utf8') === snapshot) {
      fs.writeFileSync(file, owner); break;
    }
    if (Date.now() >= until) throw Object.assign(new Error('期限台帳を別プロセスが更新中です（lock timeout）'), { code: 'DEADLINE_TIMEOUT' });
    await new Promise(resolve => setTimeout(resolve, Math.min(pollMs, until - Date.now())));
  }
  try { return await fn(); }
  finally {
    if (fs.readFileSync(file, 'utf8') === owner) fs.writeFileSync(file, `0 ${randomUUID()}`);
  }
}
export function googleClient({ getToken = getDriveToken, fetchImpl = gwsFetch } = {}) {
  const tokens = new Map();
  const tokenRoutes = new Map();
  return async function request(url, { user = 'kim@orgiast.jp', scope = 'https://www.googleapis.com/auth/drive', method = 'GET', body, rawBody, contentType, text = false, buffer = false, signal } = {}) {
    signal?.throwIfAborted();
    const requestedKey = `${user}|${scope}`;
    const key = tokenRoutes.get(requestedKey) || requestedKey;
    let token = tokens.get(key);
    if (!token || token.expires < Date.now()) {
      let tokenUser = user;
      let tokenScope = scope;
      let value;
      try { value = await getToken({ impersonate: tokenUser, scope: tokenScope, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000) }); }
      catch (e) {
        signal?.throwIfAborted();
        if (user === 'kim@orgiast.jp' && /\/auth\/calendar(?:\.|$)/.test(scope)) throw e;
        if (e.message !== `鍵なし経路は ${GWS_USER} 固定です`) throw e;
        tokenUser = GWS_USER;
        if (tokenScope === 'https://www.googleapis.com/auth/spreadsheets') tokenScope = 'https://www.googleapis.com/auth/drive';
        value = await getToken({ impersonate: tokenUser, scope: tokenScope, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000) });
      }
      token = { value, expires: Date.now() + 45 * 60000 };
      const tokenKey = `${tokenUser}|${tokenScope}`;
      tokens.set(tokenKey, token);
      tokenRoutes.set(requestedKey, tokenKey);
    }
    signal?.throwIfAborted();
    const timeout = Number(process.env.DEADLINE_FETCH_TIMEOUT_MS) || 60_000;
    const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout);
    let response;
    try { response = await fetchImpl(url, { method, headers: { Authorization: `Bearer ${token.value}`, 'Content-Type': rawBody ? contentType : 'application/json' }, body: rawBody || (body ? JSON.stringify(body) : undefined), signal: requestSignal }); }
    catch (error) { throw new Error(`Google ${method} fetch failed: ${error.message}`, { cause: error }); }
    if (!response.ok) {
      let detail = '';
      try {
        detail = redactSecrets((await response.text())
          .replaceAll(token.value, '***REDACTED***')
          .replace(/\bBearer\s+[\w.~/+\-=]+|\bya29\.[\w.-]+/gi, '***REDACTED***')
          .replace(/("(?:access_token|refresh_token|id_token|token|api_key|client_secret)"\s*:\s*)"(?:\\.|[^"\\])*"/gi, '$1"***REDACTED***"'))
          .slice(0, 300);
      } catch { /* Preserve the HTTP status if the body cannot be read. */ }
      throw Object.assign(new Error(`Google ${method} HTTP ${response.status}${detail ? `: ${detail}` : ''}`), { status: response.status });
    }
    if (response.status === 204) return null;
    return buffer ? Buffer.from(await response.arrayBuffer()) : text ? response.text() : response.json();
  };
}
export function parseRows(values, tab = '期限台帳') {
  const header = values[0] || [];
  if (HEADERS.some(h => !header.includes(h))) throw new Error(`${tab}: 見出しが不足しています`);
  return values.slice(1).flatMap((cells, i) => {
    if (!cells[header.indexOf('ID')] && !cells[header.indexOf('件名')]) return [];
    const row = Object.fromEntries(FIELDS.map((key, j) => [key, cells[header.indexOf(HEADERS[j])] ?? '']));
    return [{ ...row, status: normalizeStatus(row.status), due: parseSheetDate(row.due), notifyCount: Number(row.notifyCount) || 0, rowNumber: i + 2, tab, header }];
  });
}
export function serializeRow(row) { return FIELDS.map(k => row[k] ?? ''); }
export async function readArchive(ledger) {
  try { return await ledger.read(ARCHIVE_TAB); }
  catch (error) {
    // 移行前の台帳だけはタブがない。通信障害時に空として採番しない。
    if (/Unable to parse range/i.test(error.message)) return [];
    throw error;
  }
}
export function uniqueRow(rows, id, tab = '期限台帳') {
  const matches = rows.filter(row => row.id === id);
  if (matches.length > 1) throw new Error(`${tab}: ID重複 ${id}（${matches.map(row => row.title).join('、')}）`);
  return matches[0];
}
export function createLedger({ sheets = createSheetsClient({ fetchImpl: gwsFetch }), config } = {}) {
  async function read(tab = '期限台帳') {
    try { return parseRows(await sheets.get(config.sheetId, `${quoteTab(tab)}!A1:Q`), tab); }
    catch (error) {
      // Sheetsクライアントが詳細を省く場合は、タブが存在しないことを確認する。
      if (tab === ARCHIVE_TAB && /HTTP 400/.test(error.message) && sheets.metadata) {
        const meta = await sheets.metadata(config.sheetId);
        if (!meta.sheets.some(s => s.properties.title === tab)) return [];
      }
      throw error;
    }
  }
  const append = (rows, tab = '期限台帳') => rows.length ? sheets.append(config.sheetId, `${quoteTab(tab)}!A:Q`, rows.map(serializeRow)) : Promise.resolve();
  function patchData(row, changes) {
    // Commit status last: a failed deferral must never hide the old deadline.
    const entries = Object.entries(changes).sort(([a], [b]) => Number(a === 'status') - Number(b === 'status'));
    return entries.map(([key, value]) => {
      const field = FIELDS.indexOf(key); if (field < 0) throw new Error(`未知の列: ${key}`);
      return { range: `${quoteTab(row.tab || '期限台帳')}!${columnLetter(row.header.indexOf(HEADERS[field]))}${row.rowNumber}`, values: [[value ?? '']] };
    });
  }
  async function writeData(data) {
    if (!data.length) return;
    if (typeof sheets.batchUpdate === 'function') await sheets.batchUpdate(config.sheetId, data);
    else {
      for (const { range, values } of data) await sheets.update(config.sheetId, range, values);
    }
  }
  async function patch(id, changes, tab = '期限台帳') {
    const row = uniqueRow(await read(tab), id, tab);
    if (!row) throw new Error(`${tab}: ${id} が見つかりません`);
    await writeData(patchData(row, changes));
    return { ...row, ...changes };
  }
  // Queue many cell updates into one values.batchUpdate. Prefer in-memory row
  // metadata (rowNumber/header) from the earlier read so this never re-GETs.
  async function batchPatch(entries, tab = '期限台帳') {
    if (!entries.length) return [];
    let rows;
    const data = [];
    const results = [];
    for (const entry of entries) {
      let row = entry.rowNumber && entry.header ? entry : null;
      if (!row) {
        rows ||= await read(tab);
        row = entry.rowNumber ? rows.find(r => r.rowNumber === entry.rowNumber && r.id === entry.id) : uniqueRow(rows, entry.id, tab);
        if (!row) throw new Error(`${tab}: ${entry.id} が見つかりません`);
      }
      data.push(...patchData({ ...row, tab: row.tab || tab }, entry.changes));
      results.push({ id: entry.id, ...entry.changes });
    }
    await writeData(data);
    return results;
  }
  return { read, append, patch, batchPatch, sheets };
}
export const normalizeTitle = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
export function isDuplicate(row, rows) {
  return rows.some(r => row.sourceId && r.sourceId === row.sourceId || row.due && r.due && normalizeTitle(row.title) === normalizeTitle(r.title) && Math.abs(daysUntil(r.due, row.due)) <= 2);
}
export function nextId(rows) {
  return `D-${String(Math.max(0, ...rows.map(r => Number(/^D-(\d+)$/.exec(r.id)?.[1]) || 0)) + 1).padStart(3, '0')}`;
}
export function normalizeSeed(input, today = jstDate()) {
  const row = Object.fromEntries(FIELDS.map((key, i) => [key, input[key] ?? input[HEADERS[i]] ?? '']));
  row.title ||= input.subject || ''; row.sourceId ||= input.sourceRef || input.messageId || '';
  row.quote ||= input.evidence || ''; row.notes ||= input.note || '';
  const mailbox = /^gmail:(.+@.+)$/i.exec(row.source)?.[1];
  if (mailbox && row.sourceId && !row.sourceId.startsWith('gmail:')) {
    row.notes = JSON.stringify({ mailbox, messageId: row.sourceId }) + (row.notes ? '\n' + row.notes : '');
    row.sourceId = `gmail:${mailbox}:${row.sourceId}`; row.source = 'Gmail';
  }
  row.due = parseSheetDate(row.due); row.kind = KINDS.includes(row.kind) ? row.kind : 'その他';
  row.assignee ||= row.kind === '支払' ? '経理' : 'kim'; row.detectedAt ||= today;
  row.status = normalizeStatus(row.status); row.notifyCount = 0;
  if (!row.title || !row.sourceId) throw new Error('初期データには件名と出典IDが必要です');
  return row;
}
export async function initialize({ home = defaultHome(), sheets = createSheetsClient({ fetchImpl: gwsFetch }), request = googleClient() } = {}) {
  const config = loadConfig(home);
  if (!config.sheetId) {
    const created = await request('https://sheets.googleapis.com/v4/spreadsheets', { scope: 'https://www.googleapis.com/auth/spreadsheets', method: 'POST', body: {
      properties: { title: '期限台帳' }, sheets: ['期限台帳','候補',ARCHIVE_TAB,'使い方'].map(title => ({ properties: { title, gridProperties: { columnCount: 17, frozenRowCount: 1 } } })),
    } });
    if (!created.spreadsheetId) throw new Error('期限台帳の作成応答にIDがありません');
    config.sheetId = created.spreadsheetId;

    // Persist immediately: partial sharing/header failure must reuse the same book.
    saveJson(dataPath(home, 'config.json'), config);
    await ensureKimEditor(config.sheetId, { token: 'request-adapter', created: true, api: async (_token, url, options = {}) => { const value = await request(url, { method: options.method || 'GET', ...(options.body ? { body: JSON.parse(options.body) } : {}) }); return { json: async () => value }; } });
  }
  for (const tab of ['期限台帳','候補',ARCHIVE_TAB,'使い方']) {
    const meta = await sheets.metadata(config.sheetId);
    if (!meta.sheets.some(s => s.properties.title === tab)) await request(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(config.sheetId)}:batchUpdate`, { scope: 'https://www.googleapis.com/auth/spreadsheets', method: 'POST', body: { requests: [{ addSheet: { properties: { title: tab, gridProperties: { columnCount: 17, frozenRowCount: 1 } } } }] } });
    const expected = tab === '使い方' ? ['期限台帳の使い方'] : HEADERS;
    const existing = await sheets.get(config.sheetId, `${quoteTab(tab)}!A1:Q1`);
    if (!existing.length) await sheets.update(config.sheetId, `${quoteTab(tab)}!A1`, [expected]);
    else if (JSON.stringify(existing[0]) !== JSON.stringify(expected)) throw new Error(`${tab}: 見出しが異なります`);
  }
  await sheets.update(config.sheetId, "'使い方'!A2", [
    ['期限日・担当・やること・根拠を確認。状態は「未完了」「完了」の2つだけ。完了した行は「完了アーカイブ」シートへ移す。'],
    ['候補は確認後 node tools/deadline-watch.mjs --approve <候補行番号|全部>。期限未確認の候補は期限日を入力してから承認。'],
    ['延期は --defer D-003 --until YYYY-MM-DD、完了は --done D-003、不要は --drop D-003。'],
    ['残日数と通知履歴は毎朝自動更新。期限の知らせはチャットへのプッシュ（カレンダー予定は作らない）。担当がkim以外でも3日前からkimに提示。'],
  ]);
  const permissionsUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(config.sheetId)}/permissions`;
  const permissions = await request(`${permissionsUrl}?fields=permissions(id,emailAddress,role)`);
  for (const emailAddress of ['seisaku-team@orgiast.jp','cr@orgiast.jp']) {
    const existing = permissions.permissions?.find(p => p.emailAddress === emailAddress);
    if (existing && ['owner','writer'].includes(existing.role)) continue;
    await request(existing ? `${permissionsUrl}/${existing.id}` : `${permissionsUrl}?sendNotificationEmail=false`, { method: existing ? 'PATCH' : 'POST', body: existing ? { role: 'writer' } : { type: 'user', role: 'writer', emailAddress } });
  }
  const ledger = createLedger({ sheets, config });
  const all = [...await ledger.read(), ...await ledger.read('候補'), ...await readArchive(ledger)];
  const input = readJson(dataPath(home, 'seeds.json'), []);
  const seeds = Array.isArray(input) ? input : input.items || input.seeds || [];
  let added = 0;
  for (const seed of seeds) {
    const row = normalizeSeed(seed);
    if (isDuplicate(row, all)) continue;
    row.id = nextId(all); await ledger.append([row], row.status === '候補' ? '候補' : '期限台帳'); all.push(row); added++;
  }
  saveJson(dataPath(home, 'config.json'), config);
  return { sheetId: config.sheetId, url: sheetUrl(config), added };
}
if (isEntry(import.meta.url)) {
  try {
    if (process.argv.length !== 3 || process.argv[2] !== '--init') throw new Error('--init を指定してください');
    console.log(JSON.stringify(await withLedgerLock(defaultHome(), () => initialize())));
  } catch (e) { console.error(`deadline-ledger: ${e.message}`); process.exitCode = 1; }
}
