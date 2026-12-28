#!/usr/bin/env node
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NOTIFICATION_SENDER_PATTERNS } from './lib/notification-sender.mjs';
import { getDriveToken, driveApi } from './lib/drive-auth.mjs';
import { gwsFetch } from './lib/gws-proxy.mjs';
import { isEntry } from './is-entry.mjs';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const SETTINGS_SCOPE = 'https://www.googleapis.com/auth/gmail.settings.basic';
const APPLY_SCOPE = `${SETTINGS_SCOPE} https://www.googleapis.com/auth/gmail.modify`; // DWD クライアントは gmail.labels 未許可・gmail.modify は許可（2026-12-24 実測）
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const GAS_SUBJECT = 'Summary of failures for Google Apps Script';

// Concrete Gmail conditions derived from the shared sender patterns. Keep this list narrow:
// generic "noreply" would also hide invoices, bookings, and other actionable mail.
export const NOTIFICATION_FILTER_SPECS = Object.freeze([
  { name: 'Google Apps Script failures', criteria: { from: 'noreply-apps-scripts-notifications@google.com' } },
  { name: 'GitHub notifications', criteria: { from: 'notifications@github.com' } },
  { name: 'Google Apps Script failure subjects', criteria: { subject: GAS_SUBJECT } },
]);

if (!NOTIFICATION_SENDER_PATTERNS.some(pattern => pattern.test('noreply-apps-scripts-notifications@google.com'))
  || !NOTIFICATION_SENDER_PATTERNS.some(pattern => pattern.test('notifications@github.com'))) {
  throw new Error('共通通知送信者パターンと Gmail フィルタ条件が一致しません');
}

function outputDir(home = homedir()) {
  return join(home, '.claude', 'gmail-notification-filters');
}

async function api(fetchImpl, token, url, options = {}) {
  const response = await fetchImpl(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  if (!response.ok) throw new Error(`Google API ${response.status}: ${(await response.text()).slice(0, 500)}`);
  if (response.status === 204) return null;
  return response.json();
}

function includesCI(actual, expected) {
  return String(actual || '').toLowerCase().includes(String(expected || '').toLowerCase());
}

export function hasEquivalentFilter(filters, criteria) {
  return (filters || []).some(({ criteria: existing = {} }) => Object.entries(criteria).every(([key, value]) => {
    if (includesCI(existing[key], value)) return true;
    return includesCI(existing.query, `${key}:${value}`) || includesCI(existing.query, `${key}:(${value})`);
  }));
}

export function criteriaQuery(criteria) {
  if (criteria.from) return `from:${criteria.from}`;
  if (criteria.subject) return `subject:"${criteria.subject}"`;
  return criteria.query || '';
}

async function countMessages({ token, query, fetchImpl }) {
  let count = 0;
  let pageToken;
  do {
    const params = new URLSearchParams({ q: `${query} newer_than:30d`, maxResults: '500' });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await api(fetchImpl, token, `${GMAIL}/messages?${params}`);
    count += (data.messages || []).length;
    pageToken = data.nextPageToken;
  } while (pageToken);
  return count;
}

async function listAllMessages({ token, query, fetchImpl }) {
  const messages = [];
  let pageToken;
  do {
    const params = new URLSearchParams({ q: query, maxResults: '500' });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await api(fetchImpl, token, `${GMAIL}/messages?${params}`);
    messages.push(...(data.messages || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return messages;
}

export function parseGasDocumentName(subject) {
  const text = String(subject || '').trim();
  const match = text.match(/^Summary of failures for Google Apps Script:\s*(.+)$/i);
  return match?.[1]?.trim() || '';
}

function header(message, name) {
  return (message.payload?.headers || []).find(item => item.name?.toLowerCase() === name.toLowerCase())?.value || '';
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export async function runFilters({ user, apply = false, fetchImpl = gwsFetch, getToken = getDriveToken, home = homedir(), now = () => new Date() }) {
  const readToken = await getToken({ scope: READ_SCOPE, impersonate: user });
  const settingsToken = await getToken({ scope: apply ? APPLY_SCOPE : SETTINGS_SCOPE, impersonate: user });
  const filterData = await api(fetchImpl, settingsToken, `${GMAIL}/settings/filters`);
  const rows = [];
  for (const spec of NOTIFICATION_FILTER_SPECS) {
    rows.push({ ...spec, exists: hasEquivalentFilter(filterData.filter, spec.criteria), count30d: await countMessages({ token: readToken, query: criteriaQuery(spec.criteria), fetchImpl }) });
  }
  if (!apply) return { mode: 'dry', rows, created: [] };

  let labels = await api(fetchImpl, settingsToken, `${GMAIL}/labels`);
  let label = (labels.labels || []).find(item => item.name === '自動通知');
  if (!label) label = await api(fetchImpl, settingsToken, `${GMAIL}/labels`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '自動通知', labelListVisibility: 'labelShow', messageListVisibility: 'show' }) });
  const created = [];
  for (const row of rows.filter(item => !item.exists)) {
    const result = await api(fetchImpl, settingsToken, `${GMAIL}/settings/filters`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ criteria: row.criteria, action: { addLabelIds: [label.id], removeLabelIds: ['INBOX'] } }) });
    created.push({ id: result.id, criteria: row.criteria });
  }
  const dir = outputDir(home);
  await mkdir(dir, { recursive: true });
  const stamp = now().toISOString().replace(/[:.]/g, '-');
  const recordFile = join(dir, `${user.replaceAll(/[^a-z0-9@._-]/gi, '_')}-${stamp}.json`);
  await writeFile(recordFile, `${JSON.stringify({ user, createdAt: now().toISOString(), label: { id: label.id, name: label.name }, filters: created }, null, 2)}\n`, 'utf8');
  return { mode: 'apply', rows, created, recordFile };
}

export async function undoFilters({ file, fetchImpl = gwsFetch, getToken = getDriveToken }) {
  const record = JSON.parse(await readFile(file, 'utf8'));
  const token = await getToken({ scope: SETTINGS_SCOPE, impersonate: record.user });
  for (const filter of record.filters || []) await api(fetchImpl, token, `${GMAIL}/settings/filters/${encodeURIComponent(filter.id)}`, { method: 'DELETE' });
  return { user: record.user, deleted: (record.filters || []).map(item => item.id) };
}

export async function runGasInventory({ user, fetchImpl = gwsFetch, getToken = getDriveToken, driveApiImpl = driveApi, home = homedir(), now = () => new Date() }) {
  const gmailToken = await getToken({ scope: READ_SCOPE, impersonate: user });
  const stubs = await listAllMessages({ token: gmailToken, query: `subject:"${GAS_SUBJECT}" newer_than:90d`, fetchImpl });
  const counts = new Map();
  for (const stub of stubs) {
    const message = await api(fetchImpl, gmailToken, `${GMAIL}/messages/${encodeURIComponent(stub.id)}?format=metadata&metadataHeaders=Subject`);
    const name = parseGasDocumentName(header(message, 'Subject'));
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }
  const driveToken = await getToken({ scope: DRIVE_SCOPE, impersonate: user });
  const rows = [];
  for (const [name, count] of [...counts].sort(([a], [b]) => a.localeCompare(b, 'ja'))) {
    const escaped = name.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
    const params = new URLSearchParams({ q: `name = '${escaped}' and trashed = false`, fields: 'files(id,name,owners(emailAddress),modifiedTime,webViewLink)', pageSize: '10' });
    const response = await driveApiImpl(driveToken, `https://www.googleapis.com/drive/v3/files?${params}`);
    const data = await response.json();
    const file = data.files?.[0];
    rows.push({ name, count, id: file?.id || '', owner: (file?.owners || []).map(owner => owner.emailAddress).filter(Boolean).join(';'), modifiedTime: file?.modifiedTime || '', url: file?.webViewLink || (file?.id ? `https://drive.google.com/open?id=${file.id}` : '') });
  }
  const dir = outputDir(home);
  await mkdir(dir, { recursive: true });
  const stamp = now().toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `gas-inventory-${stamp}.csv`);
  const lines = [['ドキュメント名', '件数', 'Drive id', 'owner', 'modifiedTime', 'URL'], ...rows.map(row => [row.name, row.count, row.id, row.owner, row.modifiedTime, row.url])];
  await writeFile(file, `\uFEFF${lines.map(line => line.map(csvCell).join(',')).join('\r\n')}\r\n`, 'utf8');
  return { rows, file };
}

function printRows(rows) {
  console.table(rows.map(row => ({ 条件: criteriaQuery(row.criteria), 既存: row.exists ? 'あり' : 'なし', '30日件数': row.count30d, 予定: row.exists ? '変更なし' : '自動通知ラベル・受信トレイから除外' })));
}

async function main(args = process.argv.slice(2)) {
  const value = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const user = value('--user');
  if (args.includes('--undo')) {
    const file = value('--undo');
    if (!file) throw new Error('--undo には記録ファイルが必要です');
    console.log(JSON.stringify(await undoFilters({ file }), null, 2));
    return;
  }
  if (!user) throw new Error('--user <addr> が必要です');
  if (args.includes('--gas-inventory')) {
    console.log(JSON.stringify(await runGasInventory({ user }), null, 2));
    return;
  }
  const result = await runFilters({ user, apply: args.includes('--apply') });
  printRows(result.rows);
  if (result.mode === 'dry') console.log('dry-run: Gmail 設定は変更していません。');
  else console.log(JSON.stringify({ created: result.created, recordFile: result.recordFile }, null, 2));
}

if (isEntry(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
