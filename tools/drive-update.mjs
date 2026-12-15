#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { getDriveToken, driveApi } from './lib/drive-auth.mjs';
import { isEntry } from './is-entry.mjs';

export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--id') {
      const val = argv[++i];
      if (!val || val.startsWith('--')) throw new Error('missing value for --id');
      if (!/^[\w-]+$/.test(val)) throw new Error('invalid --id format');
      args.id = val;
    } else if (arg === '--file') {
      const val = argv[++i];
      if (!val || val.startsWith('--')) throw new Error('missing value for --file');
      args.file = val;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!args.id) throw new Error('--id is required');
  if (!args.file) throw new Error('--file is required');
  return args;
}

export function contentTypeFor(filePath) {
  return filePath.toLowerCase().endsWith('.md') ? 'text/markdown' : 'application/octet-stream';
}

export async function run(args = process.argv.slice(2)) {
  const opts = parseArgs(args);
  if (!existsSync(opts.file)) throw new Error(`file not found: ${opts.file}`);

  const token = await getDriveToken({ impersonate: 'seisaku-team@orgiast.jp' });
  const content = readFileSync(opts.file);
  const mimeType = contentTypeFor(opts.file);

  const url = `https://www.googleapis.com/upload/drive/v3/files/${opts.id}?uploadType=media&fields=id,name,modifiedTime,size`;
  const res = await driveApi(token, url, {
    method: 'PATCH',
    headers: { 'Content-Type': mimeType },
    body: content,
  });

  return res.json();
}

if (isEntry(import.meta.url)) {
  run().then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e.message); process.exitCode = 1; });
}
