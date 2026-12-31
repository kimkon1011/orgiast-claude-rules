#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { getOrderDriveToken, findOrderDriveFile } from './lib/drive-order-append.mjs';
import { driveApi } from './lib/drive-auth.mjs';

const FOLDER_ID = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

export function safeOrderId(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
}

function valuesFromState(value) {
  if (Array.isArray(value)) return value.map(String);
  if (value && typeof value === 'object') return Object.keys(value);
  return [];
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function parseArgs(argv) {
  const value = name => { const index = argv.indexOf(name); return index >= 0 ? argv[index + 1] : undefined; };
  const profile = process.env.USERPROFILE || os.homedir();
  const claude = path.join(profile, '.claude');
  const defaults = [
    path.join(claude, 'state', 'order-poll'),
    path.join(claude, 'tools', 'order-poll-state'),
    path.join(claude, 'tools'),
  ];
  return {
    pc: value('--pc'),
    gbReports: value('--gb-reports') ?? path.join(profile, 'gb-reports'),
    stateDirs: value('--state-dirs')?.split(';').filter(Boolean) ?? defaults,
    out: value('--out'),
    act: argv.includes('--act'),
  };
}

export function collectAck({ pc, gbReports, stateDirs, now = Date.now() }) {
  if (!pc) throw new Error('--pc は必須です');
  const prefix = `order-${pc}-`;
  const launched = [];
  const done = [];
  const doneAt = {};
  let lastDoneAt = null;
  try {
    for (const item of fs.readdirSync(gbReports, { withFileTypes: true })) {
      if (!item.isDirectory() || !item.name.startsWith(prefix)) continue;
      const safeId = item.name.slice(prefix.length);
      const donePath = path.join(gbReports, item.name, 'DONE.txt');
      launched.push(safeId);
      const stat = fs.statSync(donePath, { throwIfNoEntry: false });
      if (stat) {
        done.push(safeId);
        const iso = stat.mtime.toISOString();
        doneAt[safeId] = iso;
        if (lastDoneAt === null || iso > lastDoneAt) lastDoneAt = iso;
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const executed = new Set();
  for (const dir of stateDirs) {
    for (const stem of ['executed-order-ids', 'failed-order-ids', 'order-poll-skip']) {
      for (const id of valuesFromState(readJson(path.join(dir, `${stem}-${pc}.json`)))) executed.add(id);
    }
  }
  return { pc, updatedAt: new Date(now).toISOString(), launched: [...new Set(launched)].sort(), done: [...new Set(done)].sort(), executed: [...executed].sort(), doneAt, lastDoneAt };
}

async function publishAck(ack, deps = {}) {
  const token = await (deps.getOrderDriveToken ?? getOrderDriveToken)(deps);
  const api = deps.driveApi ?? driveApi;
  const name = `order-pickup-ack-${ack.pc}.json`;
  const body = JSON.stringify(ack, null, 2) + '\n';
  const file = await (deps.findOrderDriveFile ?? findOrderDriveFile)({ name, token, deps: { driveApi: api } });
  if (file) {
    await api(token, `${UPLOAD_URL}/${encodeURIComponent(file.id)}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body });
    return file.id;
  }
  const boundary = `order-pickup-ack-${Date.now()}`;
  const response = await api(token, `${UPLOAD_URL}?uploadType=multipart&supportsAllDrives=true&fields=id`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary="${boundary}"` },
    body: `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [FOLDER_ID], mimeType: 'application/json' })}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${body}\r\n--${boundary}--\r\n`,
  });
  return (await response.json()).id;
}

export async function runCli(argv = process.argv.slice(2), deps = {}) {
  const args = parseArgs(argv);
  const ack = collectAck(args);
  const text = JSON.stringify(ack, null, 2) + '\n';
  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, text, 'utf8');
  }
  if (args.act) await publishAck(ack, deps);
  return ack;
}

if (isEntry(import.meta.url)) {
  try { console.log(JSON.stringify(await runCli(), null, 2)); }
  catch (error) { console.error(JSON.stringify({ ok: false, error: error.message })); process.exitCode = 1; }
}
