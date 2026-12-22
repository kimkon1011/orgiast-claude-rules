import { getDriveToken, driveApi } from './drive-auth.mjs';

const filesUrl = 'https://www.googleapis.com/drive/v3/files';
const folder = 'application/vnd.google-apps.folder';

function isPending(error) {
  // driveApi throws "<status> <response body>".
  const status = error.status ?? Number(error.message?.split(' ')[0]);
  if (status !== 403) return false;
  if (error.reason) return error.reason === 'cannotDeletePermission';
  const body = error.message.replace(/^403\s+/, '');
  if (body === 'cannotDeletePermission') return true;
  try {
    return JSON.parse(body).error.errors.some(e => e.reason === 'cannotDeletePermission');
  } catch {
    return false;
  }
}

export async function ensureBackupsPrivate({
  owner, getToken = getDriveToken, api = driveApi, dryRun = false,
}) {
  if (!/^[^\s@]+@[^\s@]+$/.test(owner ?? '')) throw new Error('Invalid owner');
  const token = await getToken({ impersonate: owner });
  const result = { owner, dryRun, folders: 0, removed: 0, pending: 0,
    remaining: 0, scanned: 0, descendantDomain: 0, anyoneShared: 0 };

  async function list(url, key, fields, q) {
    const params = new URLSearchParams({ fields: `nextPageToken,${key}(${fields})`, pageSize: '100' });
    if (q) params.set('q', q);
    const rows = [];
    while (true) {
      const page = await (await api(token, `${url}?${params}`)).json();
      if (!Array.isArray(page[key])) throw new Error('Invalid Drive list response');
      rows.push(...page[key]);
      if (!page.nextPageToken) return rows;
      params.set('pageToken', page.nextPageToken);
    }
  }

  const permissionsUrl = id => `${filesUrl}/${encodeURIComponent(id)}/permissions`;
  const permissions = id => list(permissionsUrl(id), 'permissions', 'id,type');
  const roots = await list(filesUrl, 'files', 'id',
    `name='Claude-Backups' and mimeType='${folder}' and 'me' in owners and trashed=false`);
  const queue = [...new Set(roots.map(f => f.id))];
  result.folders = queue.length;
  for (const id of queue) {
    let current = await permissions(id);
    const pending = new Set();
    if (!dryRun) {
      for (const p of current) {
        if (p.type !== 'domain') continue;
        try {
          await api(token, `${permissionsUrl(id)}/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
          result.removed++;
        } catch (error) {
          if (!isPending(error)) throw error;
          pending.add(p.id);
          result.pending++;
        }
      }
      current = await permissions(id);
    }
    if (current.some(p => p.type === 'anyone')) result.anyoneShared++;
    if (current.some(p => p.type === 'domain' && !pending.has(p.id))) result.remaining++;
  }

  // 配下は検査のみ。別の所有者の項目や個別に設定された権限は変更しない。
  const seen = new Set(queue);
  for (const id of queue) {
    const children = await list(filesUrl, 'files', 'id,mimeType', `'${id}' in parents and trashed=false`);
    for (const child of children) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      if (child.mimeType === folder) queue.push(child.id);
      const acl = await permissions(child.id);
      result.scanned++;
      if (acl.some(p => p.type === 'domain')) result.descendantDomain++;
      if (acl.some(p => p.type === 'anyone')) result.anyoneShared++;
    }
  }
  result.ok = result.folders > 0 && (dryRun || result.remaining === 0);
  return result;
}
