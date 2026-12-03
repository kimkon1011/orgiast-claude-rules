#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { extractFileId } from './lib/drive-share.mjs';
import { tryRelayToken } from './lib/seisaku-gmail-token.mjs';
import { proxyCredential, gwsFetch } from './lib/gws-proxy.mjs';
import { isEntry } from './is-entry.mjs';

export const VIEW_ROLES = new Set(['reader', 'commenter', 'writer', 'fileOrganizer', 'organizer', 'owner']);
const EMAIL = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
const CHAT = /^chat:[a-z][a-z0-9_-]*:[^\s]+$/;
const invalid = message => Object.assign(new Error(message), { exitCode: 2 });
export const evidenceHome = () => process.env.ORGIAST_HOME || homedir();
export const evidencePath = (home = evidenceHome()) => path.join(home, '.claude', 'share-evidence.jsonl');
export const chatRecipientsPath = (home = evidenceHome()) => path.join(home, '.claude', 'share-chat-recipients.json');

export function normalizeKey(value) {
  const raw = String(value ?? '').trim();
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    if (url.username || url.password) throw invalid('資格情報を含むURLは記録できません');
    if (/^(?:docs|drive)\.google\.com$/i.test(url.hostname)) {
      const id = extractFileId(raw);
      if (id) return id;
    }
    url.hash = '';
    // Access-bearing query parameters (e.g. rlkey) must never be discarded.
    url.searchParams.sort();
    return url.href;
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(raw)) throw invalid('ファイルIDまたはURLを指定してください');
  return raw;
}
export function normalizeRecipient(value) {
  const raw = String(value ?? '').trim();
  if (CHAT.test(raw)) return raw; // Chat IDs may be case-sensitive.
  if (raw === 'anyone' || EMAIL.test(raw)) return raw.toLowerCase();
  throw invalid('宛先メールアドレスまたは chat:<channel>:<chatId> を指定してください');
}
function emails(value) {
  const result = [...new Set(String(value ?? '').split(',').map(x => x.trim().toLowerCase()))];
  if (!result.length || result.some(x => !EMAIL.test(x))) throw invalid('個人メールアドレスだけを指定してください。anyone/domain への共有は禁止です');
  return result;
}
export function readEvidence({ home, evidenceFile = evidencePath(home) } = {}) {
  try {
    return fs.readFileSync(evidenceFile, 'utf8').split(/\r?\n/).filter(x => x.trim()).flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
export function readChatRecipients({ home, chatFile = chatRecipientsPath(home) } = {}) {
  try {
    const result = JSON.parse(fs.readFileSync(chatFile, 'utf8'));
    if (!result || Array.isArray(result) || typeof result !== 'object') throw Error('対応表が不正です');
    return result;
  } catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}
export function chatEmails(chat, options = {}) {
  const values = (options.chatRecipients ?? readChatRecipients(options))[chat];
  if (values === undefined) return [];
  if (!Array.isArray(values) || !values.length || values.some(x => typeof x !== 'string' || !EMAIL.test(x))) throw Error('チャット宛先の対応表が不正です');
  return [...new Set(values.map(x => x.toLowerCase()))];
}
export function hasEvidence(key, recipients, { days, now = Date.now(), chat, ...options }) {
  const rows = options.evidence ?? readEvidence(options);
  const valid = rows.filter(row => row && row.key === normalizeKey(key) && VIEW_ROLES.has(row.role) &&
    ['grant', 'verify', 'manual'].includes(row.source) && Number.isFinite(Date.parse(row.ts)) &&
    now - Date.parse(row.ts) >= 0 && now - Date.parse(row.ts) <= days * 86400000);
  const has = recipient => valid.some(row => row.recipient === recipient);
  return has('anyone') || (chat && has(`chat:${chat}`)) ||
    (recipients.length > 0 && recipients.every(email => has(email.toLowerCase())));
}
export function recordEvidence({ id, to, role = 'reader', source = 'manual' }, options = {}) {
  if (!VIEW_ROLES.has(role) || !['grant', 'verify', 'manual'].includes(source)) throw invalid('権限または証跡の取得元が不正です');
  const row = { ts: new Date(options.now ?? Date.now()).toISOString(), key: normalizeKey(id), recipient: normalizeRecipient(to), role, source };
  const file = options.evidenceFile ?? evidencePath(options.home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  return row;
}
export function activePermissions(permissions, now = Date.now()) {
  return permissions.filter(p => p && !p.deleted && !p.view && VIEW_ROLES.has(p.role) &&
    (!p.expirationTime || Date.parse(p.expirationTime) > now));
}
export function individualPermission(permissions, email, now) {
  return activePermissions(permissions, now).find(p => p.type === 'user' && p.emailAddress?.toLowerCase() === email.toLowerCase());
}
export function domainPermission(permissions, email, now) {
  const domain = String(email).split('@')[1]?.toLowerCase();
  if (!domain) return undefined;
  return activePermissions(permissions, now).find(p => p.type === 'domain' && p.domain?.toLowerCase() === domain);
}
export function recipientPermission(permissions, email, now) {
  return individualPermission(permissions, email, now) ?? domainPermission(permissions, email, now);
}

// Only the existing relay/proxy routes are allowed here; never construct a key JWT.
export async function getShareToken(options = {}, dependencies = {}) {
  const args = { ...options, keyPath: '', impersonate: options.impersonate ?? 'seisaku-team@orgiast.jp', scope: 'https://www.googleapis.com/auth/drive' };
  try {
    const relay = await (dependencies.tryRelayToken ?? tryRelayToken)(args);
    if (relay) return relay;
  } catch { /* Try the server-side proxy next; do not expose credential errors. */ }
  try {
    const proxy = (dependencies.proxyCredential ?? proxyCredential)(args);
    if (proxy) return proxy;
  } catch { /* No local key fallback. */ }
  throw Error('認証がないため確認できません');
}
export async function withDeadline(work, timeoutMs = 8000) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => {
    const error = Object.assign(Error('確認がタイムアウトしました'), { name: 'TimeoutError' });
    controller.abort(error); reject(error);
  }, timeoutMs); });
  try { return await Promise.race([work(controller.signal), timeout]); }
  finally { clearTimeout(timer); controller.abort(); }
}
export function driveClient(dependencies = {}, signal) {
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const apiFetch = dependencies.apiFetch ?? ((url, options) => gwsFetch(url, options, { fetchImpl }));
  return {
    token: async (impersonate = 'seisaku-team@orgiast.jp') => {
      const value = await (dependencies.getToken ?? getShareToken)({ impersonate, signal, fetchImpl });
      signal?.throwIfAborted();
      if (!value) throw Error('認証がないため確認できません');
      return value;
    },
    json: async (url, token, options = {}) => {
      signal?.throwIfAborted();
      const response = await apiFetch(url, { ...options, signal, headers: { Authorization: `Bearer ${token}`, ...(options.headers ?? {}) } });
      if (!response.ok) throw Error(`Drive API HTTP ${response.status}`);
      const result = await response.json();
      signal?.throwIfAborted();
      return result;
    },
  };
}
export async function listPermissions(base, token, client) {
  const permissions = [], pages = new Set();
  let pageToken;
  do {
    const result = await client.json(`${base}/permissions?${new URLSearchParams({ fields: 'nextPageToken,permissions(type,role,allowFileDiscovery,emailAddress,domain,expirationTime,deleted,view)', supportsAllDrives: 'true', ...(pageToken ? { pageToken } : {}) })}`, token);
    if (!Array.isArray(result.permissions)) throw Error('権限一覧を確認できません');
    permissions.push(...result.permissions);
    pageToken = result.nextPageToken;
    if (pageToken && pages.has(pageToken)) throw Error('権限一覧のページが循環しています');
    pages.add(pageToken);
  } while (pageToken);
  return permissions;
}
export async function getPermissions(base, token, client) {
  const result = await client.json(`${base}?${new URLSearchParams({ fields: 'permissions(type,role,allowFileDiscovery,emailAddress,domain,expirationTime,deleted,view)', supportsAllDrives: 'true' })}`, token);
  return Array.isArray(result.permissions) ? result.permissions : listPermissions(base, token, client);
}
export async function grantOrVerify({ id, to, role = 'reader', grant = false }, dependencies = {}) {
  const recipients = emails(to);
  if (!['reader', 'commenter', 'writer'].includes(role)) throw invalid('reader/commenter/writer のいずれかを指定してください');
  const key = normalizeKey(id);
  if (!/^[a-zA-Z0-9_-]+$/.test(key)) throw invalid('grant/verify はGoogleファイルIDまたはGoogle URL専用です');
  return withDeadline(async signal => {
    const client = driveClient(dependencies, signal);
    const token = await client.token();
    const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(key)}`;
    if (grant) for (const emailAddress of recipients) {
      await client.json(`${base}/permissions?sendNotificationEmail=false&supportsAllDrives=true`, token, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'user', role, emailAddress }),
      });
    }
    const permissions = await getPermissions(base, token, client);
    const recorded = [], missing = [];
    for (const email of recipients) {
      const permission = recipientPermission(permissions, email, dependencies.now);
      const rank = { reader: 1, commenter: 2, writer: 3, fileOrganizer: 4, organizer: 5, owner: 6 };
      if (permission && (!grant || rank[permission.role] >= rank[role])) recorded.push(recordEvidence({ id: key, to: email, role: permission.role, source: grant ? 'grant' : 'verify' }, dependencies));
      else missing.push(email);
    }
    return { recorded, missing };
  }, dependencies.timeoutMs);
}
export async function main(argv = process.argv.slice(2), dependencies = {}) {
  try {
    const [command, ...args] = argv;
    const options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!/^--(?:id|to|role|source|chat)$/.test(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) throw invalid('引数が不正です');
      options[args[i].slice(2)] = args[i + 1];
    }
    if (command === 'link-chat') {
      if (!CHAT.test(`chat:${options.chat}`)) throw invalid('--chat <channel>:<chatId> を指定してください');
      const recipients = emails(options.to);
      const map = readChatRecipients(dependencies);
      Object.defineProperty(map, options.chat, { value: recipients, enumerable: true, configurable: true, writable: true });
      const file = dependencies.chatFile ?? chatRecipientsPath(dependencies.home);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // Atomic replacement prevents a reader from seeing a partially-written map.
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(map, null, 2) + '\n');
      fs.renameSync(temp, file);
      return 0;
    }
    if (command === 'record') {
      if (options.source !== 'manual') throw invalid('record は --source manual を指定してください');
      recordEvidence(options, dependencies); return 0;
    }
    if (!['grant', 'verify'].includes(command)) throw invalid('grant/verify/record/link-chat を指定してください');
    const result = await grantOrVerify({ ...options, grant: command === 'grant' }, dependencies);
    if (result.missing.length) { console.error(`閲覧権限を確認できません: ${result.missing.join(', ')}`); return 1; }
    console.log(`確認・記録済み: ${result.recorded.length}件`); return 0;
  } catch (error) {
    console.error(error.exitCode === 2 || error.message === '認証がないため確認できません' ? error.message : '共有権限を確認できません。認証・API・証跡台帳を点検してください');
    return error.exitCode ?? 1;
  }
}
if (isEntry(import.meta.url)) process.exitCode = await main();
