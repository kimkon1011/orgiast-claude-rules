import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { homedir } from 'node:os';

const hosts = new Set(['docs.google.com', 'sheets.google.com', 'slides.google.com', 'drive.google.com']);

// Google の画面はログイン前でも 200 になる。ID が読めない形式も GET に回さない。
export function driveId(url) {
  const host = url.hostname.replace(/\.$/, '');
  if (!hosts.has(host)) return undefined;
  if (url.port) return null;
  const path = url.pathname;
  const match = host === 'drive.google.com'
    ? path.match(/^\/(?:file\/(?:u\/\d+\/)?d|drive\/(?:u\/\d+\/)?folders)\/([\w-]+)(?:\/(?:view|edit|preview)?)?$/)
    : path.match(/^\/(?:(?:document|spreadsheets|presentation)\/)?(?:u\/\d+\/)?d\/([\w-]+)(?:\/(?:edit|view|preview|present|copy|mobilebasic)?)?$/);
  if (match) return match[1];
  const ids = url.searchParams.getAll('id');
  if (host === 'drive.google.com' && /^\/(?:open|uc)$/.test(path) && ids.length === 1 && /^[\w-]+$/.test(ids[0])) return ids[0];
  return null;
}

const roles = new Set(['reader', 'commenter', 'writer', 'fileOrganizer', 'organizer', 'owner']);
const defaultTools = join(homedir(), '.claude', 'nightly-repo', 'tools');

export async function checkDriveFile(fileId, { viewer = process.env.DRIVE_VIEWER_EMAIL,
  tools = process.env.NIGHTLY_TOOLS_DIR || defaultTools, auth, signal } = {}) {
  if (!viewer?.trim() || !/^[\w-]+$/.test(fileId)) return false;
  // 接続は必要時だけロードする。委任・プロキシ・鍵の管理は既存の接続に任せる。
  const { getDriveToken, driveApi } = auth ?? await import(pathToFileURL(join(tools, 'lib', 'drive-auth.mjs')));
  const token = await getDriveToken({ signal });
  const base = 'https://www.googleapis.com/drive/v3/files/' + fileId;
  async function read(path, fields, pageToken) {
    const query = new URLSearchParams({ fields, supportsAllDrives: 'true' });
    if (pageToken) query.set('pageToken', pageToken);
    const response = await driveApi(token, base + path + '?' + query, { method: 'GET', signal, redirect: 'error' });
    if (!response.ok || response.redirected) throw new Error('照合できません');
    return response.json();
  }
  const meta = await read('', 'id,trashed');
  if (meta.id !== fileId || meta.trashed !== false) return false;
  // https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/list
  let page;
  do {
    const data = await read('/permissions', 'nextPageToken,permissions(type,emailAddress,role,deleted,expirationTime,view)', page);
    if (data.permissions?.some(p => p.type === 'user' && !p.deleted && !p.view && roles.has(p.role)
      && (!p.expirationTime || Date.parse(p.expirationTime) > Date.now())
      && p.emailAddress?.toLowerCase() === viewer.trim().toLowerCase())) return true;
    page = data.nextPageToken;
  } while (page);
  return false;
}
