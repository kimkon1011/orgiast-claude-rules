import { randomUUID } from 'node:crypto';
import { buildAppended, extractIds, verifyAppend } from '../order-append.mjs';
import { checkEffortMax } from './effort-utils.mjs';
import { DRIVE_SCOPE, driveApi, getDriveToken } from './drive-auth.mjs';

const folderId = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
const filesUrl = 'https://www.googleapis.com/drive/v3/files';
const uploadUrl = 'https://www.googleapis.com/upload/drive/v3/files';

export function getOrderDriveToken(deps = {}) {
  return (deps.getDriveToken ?? getDriveToken)({ impersonate: 'seisaku-team@orgiast.jp', scope: DRIVE_SCOPE });
}

export async function findOrderDriveFile({ name, token, deps = {} }) {
  const api = deps.driveApi ?? driveApi;
  const escapedName = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `'${folderId}' in parents and name='${escapedName}' and trashed=false`,
    orderBy: 'modifiedTime desc',
    fields: 'nextPageToken,files(id,modifiedTime)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  do {
    const { files, nextPageToken } = await (await api(token, `${filesUrl}?${params}`)).json();
    if (files?.length) return files[0];
    if (!nextPageToken) return null;
    params.set('pageToken', nextPageToken);
  } while (true);
}

export async function appendDriveOrder({ pc, block, deps = {}, effortCheckOff } = {}) {
  const ids = extractIds(block);
  if (ids.length !== 1) throw new Error(`新指示には「指示ID:」がちょうど1つ必要(検出 ${ids.length})`);
  const [orderId] = ids;
  const effort = checkEffortMax(block);
  if (!effort.ok && !effortCheckOff) throw new Error(`effort 未指定: ${effort.reason}`);
  if (!effort.ok && effortCheckOff) {
    if (effortCheckOff.length < 10) throw new Error(`effort-check-off の理由は10文字以上必要(現在 ${effortCheckOff.length}文字)`);
    console.error(`INFO: effort 検査を上書き: ${effortCheckOff}（見つけた語: ${effort.words.join(', ')}）`);
  }
  const token = await getOrderDriveToken(deps);
  const api = deps.driveApi ?? driveApi;
  const name = `order-${pc}.md`;
  const file = await findOrderDriveFile({ name, token, deps });
  const download = id => api(token, `${filesUrl}/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  let fileId = file?.id;
  let before = '';
  if (fileId) {
    const response = await download(fileId);
    before = await response.text();
    if (extractIds(before).includes(orderId)) throw new Error(`指示ID ${orderId} は既に存在する`);
    const etag = response.headers?.get('etag');
    await api(token, `${uploadUrl}/${encodeURIComponent(fileId)}?uploadType=media&supportsAllDrives=true`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'text/markdown; charset=UTF-8', ...(etag ? { 'If-Match': etag } : {}) },
      body: buildAppended(before, block),
    });
  } else {
    const boundary = randomUUID();
    const metadata = { name, parents: [folderId], mimeType: 'text/markdown' };
    const response = await api(token, `${uploadUrl}?uploadType=multipart&supportsAllDrives=true&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary="${boundary}"` },
      body: `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${buildAppended(before, block)}\r\n--${boundary}--\r\n`,
    });
    ({ id: fileId } = await response.json());
    if (!fileId) throw new Error('drive_order_file_id_missing');
  }
  const after = await (await download(fileId)).text();
  const problems = verifyAppend(before, after, orderId);
  if (problems.length) throw new Error(problems.join(' / '));
  return { fileId, orderId, pc };
}
