import fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { extractFileId } from './drive-share.mjs';

const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const googleHosts = new Set(['docs.google.com', 'drive.google.com']);
const hostIs = (host, domain) => host === domain || host.endsWith('.' + domain);

export function extractShareLinks(text) {
  const links = [];
  for (const raw of new Set(String(text).match(/https?:\/\/[^\s<>"'\\)\]。」、]+/gi) ?? [])) {
    const url = raw.replace(/[.,;!?]+$/, '');
    let parsed;
    try { parsed = new URL(url); } catch { continue; }
    const host = parsed.hostname;
    let provider, id;
    if (googleHosts.has(host)) {
      // Public Forms response URLs are not Drive file shares.
      if (/\/forms\/d\/e\//.test(parsed.pathname)) continue;
      id = extractFileId(url);
      if (!id && !/\/(?:d|folders)\/|[?&]id=/.test(url)) continue;
      provider = 'google';
    } else if ((hostIs(host, 'dropbox.com') && /^\/(?:s|scl|sh)(?:\/|$)/.test(parsed.pathname)) || host === 'dl.dropboxusercontent.com') provider = 'dropbox';
    else if (host === '1drv.ms' || host === 'onedrive.live.com' || hostIs(host, 'sharepoint.com')) provider = 'onedrive';
    else if (hostIs(host, 'box.com')) provider = 'box';
    else if (['mega.nz', 'wetransfer.com', 'we.tl', 'icloud.com', 'mediafire.com'].some(domain => hostIs(host, domain))) provider = 'other-storage';
    if (provider) links.push({ provider, url, ...(id ? { id } : {}) });
  }
  return links;
}

// Bound the entire operation, including JSON parsing and mocks that ignore abort.
async function deadline(work, timeoutMs = 8000) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => work(controller.signal)),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('確認がタイムアウトしました'));
        }, timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

export async function getOwnOAuthToken({ fetchImpl = globalThis.fetch, home = process.env.USERPROFILE || homedir(), timeoutMs = 8000, signal } = {}) {
  try {
    const credentials = JSON.parse(fs.readFileSync(join(home, '.clasprc.json'), 'utf8')).tokens?.default;
    const { client_id, client_secret, refresh_token } = credentials ?? {};
    if (![client_id, client_secret, refresh_token].every(v => typeof v === 'string' && v)) throw Error();
    return await deadline(async localSignal => {
      const response = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }),
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, localSignal]) : localSignal,
      });
      if (response.status !== 200) throw Error();
      const data = await response.json();
      if (typeof data.access_token !== 'string' || !data.access_token) throw Error();
      return data.access_token;
    }, timeoutMs);
  } catch { throw Error('本人OAuthの取得に失敗しました'); }
}

const ROLES = new Set(['owner', 'organizer', 'fileOrganizer', 'writer', 'commenter', 'reader']);
export async function checkRecipientAccess({ fileId, recipients, token, fetchImpl = globalThis.fetch, timeoutMs = 8000, signal }) {
  try {
    if (!/^[\w-]+$/.test(fileId) || !token || !recipients.length || !recipients.every(email => EMAIL.test(email))) throw Error('確認不能');
    return await deadline(async localSignal => {
      const activeSignal = signal ? AbortSignal.any([signal, localSignal]) : localSignal;
      const base = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId);
      const json = async url => {
        const res = await fetchImpl(url, { headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: activeSignal });
        if (res.status !== 200) throw Error('Drive API HTTP ' + res.status);
        const data = await res.json();
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('確認不能');
        return data;
      };
      const meta = await json(base + '?fields=mimeType,driveId&supportsAllDrives=true');
      if (meta.driveId) return { status: 'unknown', reason: '共有ドライブのメンバー継承を確認できません' };
      if (typeof meta.mimeType !== 'string' || !meta.mimeType) throw Error('確認不能');
      const permissions = [], pages = new Set();
      let pageToken;
      do {
        const query = new URLSearchParams({ fields: 'nextPageToken,permissions(type,role,emailAddress,domain,allowFileDiscovery,deleted,expirationTime)', supportsAllDrives: 'true', ...(pageToken ? { pageToken } : {}) });
        const page = await json(base + '/permissions?' + query);
        if (!Array.isArray(page.permissions) || page.permissions.some(p => !p || typeof p.type !== 'string' || typeof p.role !== 'string')) throw Error('確認不能');
        permissions.push(...page.permissions);
        pageToken = page.nextPageToken;
        if (pageToken && (typeof pageToken !== 'string' || pages.has(pageToken))) throw Error('確認不能');
        pages.add(pageToken);
      } while (pageToken);
      const valid = permissions.filter(p => ROLES.has(p.role) && !p.deleted && (!p.expirationTime || Date.parse(p.expirationTime) > Date.now()));
      const anyone = valid.some(p => p.type === 'anyone');
      const access = recipients.map(email => {
        const normalized = email.toLowerCase();
        const personal = valid.some(p =>
          (p.type === 'user' || p.type === 'group') && p.emailAddress?.toLowerCase() === normalized ||
          p.type === 'domain' && p.domain?.toLowerCase() === normalized.split('@')[1]);
        return { email, personal, allowed: personal || anyone };
      });
      return { status: access.every(r => r.allowed) ? 'allowed' : 'denied', access };
    }, timeoutMs);
  } catch (error) {
    const reason = /^(?:Drive API HTTP \d{3}|確認がタイムアウトしました)$/.test(error?.message ?? '') ? error.message : 'Drive権限を確認できません';
    return { status: 'unknown', reason };
  }
}

function guidance(id, recipients) {
  if (!id) return 'ファイルIDを確認し、相手個人への共有権限を確認してください。';
  return recipients.map(email => 'node tools/drive-share.mjs --id ' + id + ' --to ' + email + '（個人に付与。社内=編集者、社外=コメント可。通知メールなし）').join('\n');
}

export async function judgeShareSend({ text, recipients = [], channel, deps = {} }) {
  const links = extractShareLinks(text);
  if (!links.length) return { decision: 'pass', checks: [] };
  if (links.some(link => link.provider !== 'google')) return { decision: 'block', checks: [], reason: '未対応ストレージ: 本人OAuthで権限照会できないため送信停止。相手個人に共有したうえで、相手が開けることを確認してから送る。' };
  const emails = [...new Set(recipients.filter(e => typeof e === 'string' && EMAIL.test(e)).map(e => e.toLowerCase()))];
  if (!emails.length || recipients.some(e => typeof e !== 'string' || !EMAIL.test(e))) return { decision: 'block', checks: [], reason: '宛先個人のメールが特定できないため送信停止。\n' + links.map(l => guidance(l.id, ['<相手のメール>'])).join('\n') };
  if (links.some(l => !l.id)) return { decision: 'block', checks: [], reason: 'GoogleファイルIDを特定できないため送信停止。' };
  const ids = [...new Set(links.map(l => l.id))];
  try {
    return await deadline(async signal => {
      const token = await (deps.getToken ?? getOwnOAuthToken)({ fetchImpl: deps.fetchImpl, home: deps.home, signal, timeoutMs: deps.timeoutMs });
      const checks = await Promise.all(ids.map(async fileId => ({
        fileId, ...await checkRecipientAccess({ fileId, recipients: emails, token, fetchImpl: deps.fetchImpl, timeoutMs: deps.timeoutMs, signal }),
      })));
      const failures = checks.filter(c => c.status !== 'allowed');
      return failures.length ? {
        decision: 'block', checks,
        reason: failures.map(c => (c.reason ?? '宛先に共有権限がありません') + '。送信停止。\n' + guidance(c.fileId, c.access?.filter(r => !r.allowed).map(r => r.email) ?? emails)).join('\n'),
      } : { decision: 'pass', checks };
    }, deps.timeoutMs);
  } catch {
    return { decision: 'block', checks: [], reason: '本人OAuthまたはDrive権限の確認に失敗しました。送信停止。\n' + ids.map(id => guidance(id, emails)).join('\n') };
  }
}
