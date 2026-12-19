#!/usr/bin/env node
import fs from 'node:fs';
import { getDriveToken, driveApi } from './lib/drive-auth.mjs';
import { ensureKimEditor } from './lib/kim-editor.mjs';
import { isEntry } from './is-entry.mjs';

export const FOLDER_ID = process.env.GREPORTS_FOLDER_ID || '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
export const ARCHIVE_NAME = '_dup-archive-20261211';
const IMPERSONATE = process.env.GREPORTS_IMPERSONATE || 'seisaku-team@orgiast.jp';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const TARGET = /^(?:usage|summary)-.+\.md$/;
const COLUMNS = ['name', 'id', 'modifiedTime', 'createdTime', 'size', 'md5', 'owner', 'lastModifyingUser', 'is_canonical'];
const FIELDS = 'id,name,parents,trashed,mimeType,modifiedTime,createdTime,size,md5Checksum,owners(emailAddress),lastModifyingUser(emailAddress)';
const endpoint = 'https://www.googleapis.com/drive/v3/files';
const escapeQuery = value => String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const inParent = (file, parent, name) => file && !file.trashed && file.parents?.includes(parent) && file.name === name && file.mimeType !== FOLDER_MIME;

async function getPresent(client, id) {
  try { return await client.get(id); } catch (error) {
    if (error.status === 404 || /^404\b/.test(error.message)) return null;
    throw error;
  }
}

export function createDriveClient(token, { api = driveApi, impersonate = IMPERSONATE, ensure = ensureKimEditor } = {}) {
  async function request(url, options = {}) {
    return (await api(token, url, { ...options, signal: AbortSignal.timeout(30000) })).json();
  }
  return {
    async list(parent) {
      const files = [];
      let pageToken;
      do {
        const params = new URLSearchParams({ q: `'${escapeQuery(parent)}' in parents and trashed=false`,
          fields: `nextPageToken,files(${FIELDS})`, pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
        if (pageToken) params.set('pageToken', pageToken);
        const page = await request(`${endpoint}?${params}`);
        if (!Array.isArray(page.files)) throw new Error('Invalid Drive list response');
        files.push(...page.files);
        pageToken = page.nextPageToken;
      } while (pageToken);
      return files;
    },
    get(id) { return request(`${endpoint}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${FIELDS}`); },
    move(id, from, to) {
      const params = new URLSearchParams({ addParents: to, removeParents: from, supportsAllDrives: 'true', fields: 'id,name,parents,trashed' });
      return request(`${endpoint}/${encodeURIComponent(id)}?${params}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    },
    createArchive(parent) {
      return request(`${endpoint}?supportsAllDrives=true&fields=id,name,parents,mimeType`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: ARCHIVE_NAME, mimeType: FOLDER_MIME, parents: [parent] }) });
    },
    ensureEditor(id, created) { return ensure(id, { token, actingUser: impersonate, created, api }); },
  };
}

export function makePlan(files, impersonate = IMPERSONATE) {
  const groups = new Map();
  for (const file of files) {
    if (file.trashed || file.mimeType === FOLDER_MIME || !TARGET.test(file.name)) continue;
    if (!groups.has(file.name)) groups.set(file.name, []);
    groups.get(file.name).push(file);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).flatMap(([name, group]) => {
    if (group.length < 2) return [];
    const newest = [...group].sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')) || a.id.localeCompare(b.id));
    const canonical = newest.find(f => f.lastModifyingUser?.emailAddress?.toLowerCase() === impersonate.toLowerCase()) || newest[0];
    return newest.map(f => ({ name, id: f.id, modifiedTime: f.modifiedTime || '', createdTime: f.createdTime || '', size: f.size || '',
      md5: f.md5Checksum || '', owner: (f.owners || []).map(o => o.emailAddress).join(';'),
      lastModifyingUser: f.lastModifyingUser?.emailAddress || '', is_canonical: f.id === canonical.id }));
  });
}

export function planCsv(rows) {
  const cell = value => '"' + String(value).replace(/"/g, '""') + '"';
  return [COLUMNS.join(','), ...rows.map(row => COLUMNS.map(key => cell(row[key])).join(','))].join('\r\n') + '\r\n';
}

export function parsePlan(csv) {
  // RFC4180 quoted fields, including commas, quotes and newlines in metadata.
  const records = [];
  let row = [], cell = '', quoted = false, closed = false;
  const input = csv.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') { quoted = false; closed = true; }
      else cell += ch;
    } else if (ch === ',' || ch === '\n' || ch === '\r') {
      row.push(cell); cell = ''; closed = false;
      if (ch !== ',') { records.push(row); row = []; if (ch === '\r' && input[i + 1] === '\n') i++; }
    } else if (ch === '"' && !cell && !closed) quoted = true;
    else { if (closed || ch === '"') throw new Error('Invalid CSV quoting'); cell += ch; }
  }
  if (quoted) throw new Error('Unclosed CSV quote');
  if (cell || row.length || closed) records.push([...row, cell]);
  if (records.shift()?.join(',') !== COLUMNS.join(',')) throw new Error('Invalid plan columns');
  const rows = records.map(values => {
    if (values.length !== COLUMNS.length || !['true', 'false'].includes(values.at(-1))) throw new Error('Invalid plan row');
    const record = Object.fromEntries(COLUMNS.map((key, i) => [key, values[i]]));
    record.is_canonical = record.is_canonical === 'true';
    return record;
  });
  validatePlan(rows);
  return rows;
}

function validatePlan(rows) {
  const ids = new Set(), groups = new Map();
  for (const row of rows) {
    if (!TARGET.test(row.name) || !/^[\w-]+$/.test(row.id) || ids.has(row.id) || typeof row.is_canonical !== 'boolean') throw new Error('Invalid/duplicate plan ID or name');
    ids.add(row.id);
    if (!groups.has(row.name)) groups.set(row.name, []);
    groups.get(row.name).push(row);
  }
  for (const group of groups.values()) if (group.length < 2 || group.filter(r => r.is_canonical).length !== 1) throw new Error('Plan requires exactly one canonical per duplicate name');
}

async function archiveFolder(client, root, create = false) {
  const matches = (await client.list(root)).filter(f => f.name === ARCHIVE_NAME && !f.trashed);
  if (matches.length > 1 || (matches[0] && matches[0].mimeType !== FOLDER_MIME)) throw new Error('Ambiguous archive folder');
  let folder = matches[0];
  if (!folder && create) folder = await client.createArchive(root);
  if (!folder) return null;
  if (create) {
    await client.ensureEditor(folder.id, matches.length === 0);
    folder = await client.get(folder.id);
    if (folder.trashed || folder.name !== ARCHIVE_NAME || folder.mimeType !== FOLDER_MIME || !folder.parents?.includes(root)) throw new Error('Archive folder read-back failed');
  }
  return folder;
}

export async function applyPlan(rows, { client, log, root = FOLDER_ID, now = () => new Date().toISOString() }) {
  validatePlan(rows);
  if (!rows.length) return [];
  // Fail before any Drive mutations if the audit log cannot be opened.
  const fd = fs.openSync(log, 'a');
  const results = [];
  try {
    const archive = await archiveFolder(client, root, true);
    for (const row of rows.filter(r => !r.is_canonical)) {
      const record = { id: row.id, name: row.name, from: root, to: archive.id, result: 'skip', at: now() };
      try {
        const file = await getPresent(client, row.id);
        const canonical = rows.find(r => r.name === row.name && r.is_canonical);
        const original = await getPresent(client, canonical.id);
        if (!inParent(file, root, row.name) || !inParent(original, root, row.name)) record.reason = 'parent/name/canonical changed';
        else {
          const moved = await client.move(row.id, root, archive.id);
          if (!inParent(moved, archive.id, row.name) || moved.parents.includes(root)) throw new Error('Move read-back failed');
          record.result = 'success';
        }
      } catch (error) { record.result = 'failed'; record.reason = error.message; }
      fs.writeSync(fd, JSON.stringify(record) + '\n'); fs.fsyncSync(fd);
      results.push(record);
    }
  } finally { fs.closeSync(fd); }
  return results;
}

export async function undoLog(log, { client, root = FOLDER_ID, now = () => new Date().toISOString() }) {
  const records = fs.readFileSync(log, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const moves = records.filter(r => r.result === 'success' && r.operation !== 'undo').reverse();
  for (const row of moves) if (row.from !== root || !TARGET.test(row.name) || !/^[\w-]+$/.test(row.id) || !/^[\w-]+$/.test(row.to) || row.to === root) throw new Error('Invalid undo log');
  const results = [], seen = new Set();
  const fd = fs.openSync(log, 'a');
  try {
    for (const row of moves) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      const record = { id: row.id, name: row.name, from: row.to, to: root, operation: 'undo', result: 'skip', at: now() };
      try {
        const folder = await client.get(row.to), file = await client.get(row.id);
        if (folder.trashed || folder.name !== ARCHIVE_NAME || folder.mimeType !== FOLDER_MIME || !folder.parents?.includes(root)
          || !inParent(file, row.to, row.name)) record.reason = 'parent/name changed or already restored';
        else {
          const moved = await client.move(row.id, row.to, root);
          if (!inParent(moved, root, row.name) || moved.parents.includes(row.to)) throw new Error('Undo read-back failed');
          record.result = 'success';
        }
      } catch (error) { record.result = 'failed'; record.reason = error.message; }
      fs.writeSync(fd, JSON.stringify(record) + '\n'); fs.fsyncSync(fd);
      results.push(record);
    }
  } finally { fs.closeSync(fd); }
  return results;
}

export async function verifyPlan(rows, { client, root = FOLDER_ID }) {
  validatePlan(rows);
  const direct = await client.list(root);
  const folders = direct.filter(f => f.name === ARCHIVE_NAME && !f.trashed);
  const errors = [];
  if (folders.length > 1 || (folders[0] && folders[0].mimeType !== FOLDER_MIME) || (rows.length && !folders.length)) errors.push('archive folder missing/ambiguous');
  const archived = errors.length || !folders.length ? [] : await client.list(folders[0].id);
  for (const row of rows.filter(r => r.is_canonical)) {
    const matches = direct.filter(f => f.name === row.name);
    if (matches.length !== 1 || matches[0].id !== row.id) errors.push(`${row.name}: canonical mismatch`);
    const expected = rows.filter(r => r.name === row.name && !r.is_canonical).map(r => r.id).sort();
    const actual = archived.filter(f => f.name === row.name).map(f => f.id).sort();
    if (JSON.stringify(expected) !== JSON.stringify(actual)) errors.push(`${row.name}: archive mismatch`);
  }
  return { ok: errors.length === 0, names: rows.filter(r => r.is_canonical).length, archiveCount: archived.length,
    plannedArchiveCount: rows.filter(r => !r.is_canonical).length, errors };
}

export async function main(argv, { client, getToken = getDriveToken, output = console.log } = {}) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!['--plan', '--plan-file', '--log', '--undo', '--apply', '--verify'].includes(flag) || flags.has(flag)) throw new Error('Invalid arguments');
    if (['--apply', '--verify'].includes(flag)) flags.set(flag, true);
    else {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`Missing value: ${flag}`);
      flags.set(flag, argv[++i]);
    }
  }
  const modes = ['--plan', '--apply', '--undo', '--verify'].filter(flag => flags.has(flag));
  if (modes.length !== 1) throw new Error('Choose --plan <csv>, --apply --plan-file <csv> --log <jsonl>, --undo <jsonl>, or --verify --plan-file <csv>');
  const mode = modes[0];
  const allowed = mode === '--apply' ? [mode, '--plan-file', '--log'] : mode === '--verify' ? [mode, '--plan-file'] : [mode];
  if (flags.size !== allowed.length || allowed.some(flag => !flags.has(flag))) throw new Error('Invalid mode arguments');
  const rows = flags.has('--plan-file') ? parsePlan(fs.readFileSync(flags.get('--plan-file'), 'utf8')) : null;
  client ??= createDriveClient(await getToken({ impersonate: IMPERSONATE }));
  if (mode === '--plan') {
    const plan = makePlan(await client.list(FOLDER_ID));
    fs.writeFileSync(flags.get(mode), planCsv(plan), 'utf8');
    output(JSON.stringify({ names: plan.filter(r => r.is_canonical).length, extra: plan.filter(r => !r.is_canonical).length }));
    return 0;
  }
  if (mode === '--verify') {
    const result = await verifyPlan(rows, { client }); output(JSON.stringify(result)); return result.ok ? 0 : 1;
  }
  const results = mode === '--apply' ? await applyPlan(rows, { client, log: flags.get('--log') }) : await undoLog(flags.get('--undo'), { client });
  output(JSON.stringify(results));
  return results.some(r => r.result !== 'success') ? 1 : 0;
}

if (isEntry(import.meta.url)) main(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => {
  console.error(error.message); process.exitCode = 1;
});
