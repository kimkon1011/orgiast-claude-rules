#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import { headingOrderId } from './lib/order-parse.mjs';
import { resolvePcNumber } from './lib/pc-number.mjs';
import { pickupEvidence } from './order-pickup-watch.mjs';
import { findOrderDriveFile, getOrderDriveToken } from './lib/drive-order-append.mjs';
import { driveApi } from './lib/drive-auth.mjs';

const LOG = 'order-format-guard-log.md';
const HOME = process.env.ORGIAST_HOME || os.homedir();
const hash = text => createHash('sha256').update(text).digest('hex');
const conflict = error => error.status === 412 || /^412\b/.test(error.message);
const heartbeat = pc => `order-format-guard-heartbeat-${pc}.json`;

function placedAtFromId(id) {
  const m = /^(20\d{2})(\d{2})(\d{2})-(\d{2})(\d{2})(?:-|$)/.exec(id);
  if (!m) return NaN;
  const [, y, month, d, h, minute] = m;
  const local = `${y}-${month}-${d}T${h}:${minute}`;
  const ms = Date.parse(local + ':00Z');
  // Date.parse が翌月・翌日に繰り上げる不正な日時も除外する。
  if (!Number.isFinite(ms) || !new Date(ms).toISOString().startsWith(local)) return NaN;
  return ms - 9 * 3600000;
}

export function findMissingIdHeadings(text, { now = Date.now(), maxAgeHours = 24, pickedIds = [] } = {}) {
  const lines = text.split(/\r?\n/);
  const excluded = new Set(pickedIds);
  const targets = [];
  for (const [lineIndex, heading] of lines.entries()) {
    if (!heading.trimStart().startsWith('#')) continue;
    const id = headingOrderId(heading.trimStart());
    if (!id || excluded.has(id)) continue;
    const age = now - placedAtFromId(id);
    if (maxAgeHours !== null && !(age >= 0 && age <= maxAgeHours * 3600000)) continue;
    let next = lineIndex + 1;
    while (next < lines.length && !lines[next].trim()) next++;
    const line = lines[next]?.trimStart() ?? '';
    if (line.startsWith('指示ID') && headingOrderId(line) === id) excluded.add(id);
    else targets.push({ lineIndex, id, heading });
  }
  return targets.filter(({ id }) => !excluded.has(id));
}

export function findUnparsableHeadings(text, { now = Date.now(), maxAgeHours = null } = {}) {
  const prefix = /^#{1,6}\s*(?:【[^】]*】\s*)?(?:指示|依頼)(?:ID)?\s*[:：]?\s*(20\d{4,7})-(?:(\d{4})(?!\d))?/;
  const result = [];
  for (const [lineIndex, heading] of text.split(/\r?\n/).entries()) {
    const line = heading.trimStart();
    const match = prefix.exec(line);
    if (!match || headingOrderId(line) !== null) continue;
    // --check-file では桁不足も報告する。通知では時刻なしを当日0時（JST）として扱う。
    if (maxAgeHours !== null) {
      const date = match[1].slice(0, 8);
      const age = now - placedAtFromId(`${date}-${match[2] ?? '0000'}`);
      if (!(age >= 0 && age <= maxAgeHours * 3600000)) continue;
    }
    result.push({ lineIndex, heading });
  }
  return result;
}

export function insertIdLines(text, targets) {
  const byLine = new Map(targets.map(t => [t.lineIndex, t.id]));
  const fallback = text.match(/\r?\n/)?.[0] ?? '\n';
  return text.split(/(?<=\n)/).map((line, index) => {
    if (!byLine.has(index)) return line;
    const eol = line.match(/\r?\n$/)?.[0];
    const added = '指示ID: ' + byLine.get(index);
    return eol ? line + added + eol : line + fallback + added;
  }).join('');
}

export function verifyOnlyInserted(before, after, ids) {
  const remaining = [...ids];
  const original = before.split(/(?<=\n)/);
  const targets = [];
  let index = 0;
  for (const line of after.split(/(?<=\n)/)) {
    if (line === original[index] || (index === original.length - 1 && line.replace(/\r?\n$/, '') === original[index])) {
      index++;
      continue;
    }
    if (!line.startsWith('指示ID: ')) return false;
    const id = headingOrderId(line.trim());
    const pos = remaining.indexOf(id);
    if (pos < 0 || !index || headingOrderId(original[index - 1].trim()) !== id) return false;
    targets.push({ lineIndex: index - 1, id });
    remaining.splice(pos, 1);
  }
  return !remaining.length && insertIdLines(before, targets) === after;
}

export function statusStale(modifiedMs, now, staleMinutes) {
  return !Number.isFinite(modifiedMs) || now - modifiedMs > staleMinutes * 60000;
}

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temp, text);
  fs.renameSync(temp, file);
}

export function fixtureDeps(dir, injected = {}) {
  const file = name => path.join(dir, name);
  async function read(name) {
    if (!fs.existsSync(file(name))) return { missing: true, text: '', modifiedMs: null };
    const text = fs.readFileSync(file(name), 'utf8');
    const stamp = file(name.replace(/\.md$/, '') + '.modified');
    const modifiedMs = fs.existsSync(stamp) ? Date.parse(fs.readFileSync(stamp, 'utf8').trim()) : fs.statSync(file(name)).mtimeMs;
    return { text, modifiedMs, etag: hash(text), id: name };
  }
  return {
    read: injected.read ?? read,
    write: injected.write ?? (async (name, text, previous) => {
      if (previous?.etag && (await read(name)).etag !== previous.etag) throw new Error('412 conflict');
      writeAtomic(file(name), text);
    }),
    inbox: injected.inbox ?? (item => fs.appendFileSync(file('inbox-log.jsonl'), JSON.stringify(item) + '\n')),
    runPickupWatch: injected.runPickupWatch ?? (() => fs.appendFileSync(file('pickup-runs.log'), 'run\n')),
  };
}

export async function driveDeps(injected = {}) {
  const token = await (injected.getOrderDriveToken ?? getOrderDriveToken)(injected);
  const api = injected.driveApi ?? driveApi;
  const find = name => (injected.findOrderDriveFile ?? findOrderDriveFile)({ name, token, deps: { driveApi: api } });
  const files = 'https://www.googleapis.com/drive/v3/files';
  const upload = 'https://www.googleapis.com/upload/drive/v3/files';
  return {
    async read(name, id) {
      const file = id ? { id } : await find(name);
      if (!file) return { missing: true, text: '', modifiedMs: null };
      const res = await api(token, `${files}/${file.id}?alt=media&supportsAllDrives=true`);
      // Response.text() は BOM を落とす。壊れた UTF-8 は置換せず更新を中止する。
      const text = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(await res.arrayBuffer());
      return { id: file.id, text, etag: res.headers.get('etag'), modifiedMs: Date.parse(file.modifiedTime) };
    },
    async write(name, text, previous) {
      const mimeType = name.endsWith('.json') ? 'application/json' : 'text/markdown';
      const file = previous ?? await find(name);
      if (file?.id) {
        const headers = { 'Content-Type': mimeType + '; charset=UTF-8' };
        if (previous) {
          if (!previous.etag) throw new Error(name + ' の ETag がありません');
          headers['If-Match'] = previous.etag;
        }
        return api(token, `${upload}/${file.id}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers, body: text });
      }
      const boundary = randomUUID();
      const meta = { name, mimeType, parents: ['1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi'] };
      const body = [`--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(meta),
        `--${boundary}`, `Content-Type: ${mimeType}; charset=UTF-8`, '', text, `--${boundary}--`, ''].join('\r\n');
      return api(token, upload + '?uploadType=multipart&supportsAllDrives=true', {
        method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body,
      });
    },
    inbox: injected.inbox ?? (async item => {
      const { addItem } = await import('./kim-inbox.mjs');
      return addItem(HOME, item, { localOnly: true, drain: false });
    }),
    runPickupWatch: injected.runPickupWatch ?? (() => promisify(execFile)(process.execPath,
      [fileURLToPath(new URL('./order-pickup-watch.mjs', import.meta.url)), '--act'], { windowsHide: true, timeout: 240000 })),
  };
}

async function appendLog(io, lines) {
  for (let attempt = 1; ; attempt++) {
    const old = await io.read(LOG);
    const separator = old.text && !old.text.endsWith('\n') ? '\n' : '';
    try {
      return await io.write(LOG, old.text + separator + lines.join('\n') + '\n', old);
    } catch (error) {
      if (!conflict(error) || attempt >= 3) throw error;
    }
  }
}

async function inspectOrder(pc, { io, now, config, dry, output, notify, invalidHeadings }) {
  const name = `order-${pc}.md`;
  const order = await io.read(name);
  const window = { now, maxAgeHours: config.maxAgeHours };
  for (const { lineIndex, heading } of findUnparsableHeadings(order.text, window)) {
    invalidHeadings.push({ pc, lineIndex, heading });
  }
  const candidates = findMissingIdHeadings(order.text, window);
  if (!candidates.length) return;
  const [summary, latest, ack] = await Promise.all([
    io.read(`summary-${pc}.md`), io.read(`latest-order-poll-${pc}.md`), io.read(`order-pickup-ack-${pc}.json`),
  ]);
  const evidence = { summaryText: summary.text, latestText: latest.text, ack: ack.text ? JSON.parse(ack.text) : null };
  const targets = candidates.filter(({ id }) => !pickupEvidence({ id, ...evidence }));
  if (!targets.length) return;
  const rows = result => targets.map(t => `- ${new Date(now).toISOString()} PC=${pc} 行=${t.lineIndex + 1} ID=${t.id} ${result}`);
  if (dry) return output(rows('挿入予定').join('\n'));

  const after = insertIdLines(order.text, targets);
  const ids = targets.map(t => t.id);
  if (!verifyOnlyInserted(order.text, after, ids)) throw new Error(name + ' 挿入前検証失敗');
  if (!order.etag) {
    await appendLog(io, rows('ETagなし・更新中止'));
    throw new Error(name + ' の ETag がありません');
  }
  try {
    await io.write(name, after, order);
  } catch (error) {
    if (conflict(error)) return appendLog(io, rows('競合'));
    await appendLog(io, rows('書き込み失敗'));
    throw error;
  }
  let saved;
  try {
    saved = await io.read(name, order.id);
  } catch (error) {
    await appendLog(io, rows('読み戻し失敗'));
    throw error;
  }
  if (saved.text !== after || !verifyOnlyInserted(order.text, saved.text, ids)) {
    try {
      await notify('verify-' + pc, order.etag, `読み戻し不一致（${name}） ${ids.join(', ')}`);
    } finally {
      await appendLog(io, rows('読み戻し不一致'));
    }
    throw new Error(name + ' 読み戻し不一致');
  }
  await appendLog(io, rows('挿入済み'));
}

export async function runCli(argv = process.argv.slice(2), injected = {}) {
  const output = injected.stdout ?? console.log;
  const value = flag => {
    const i = argv.indexOf(flag);
    if (i < 0) return undefined;
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(flag + ' の値が必要です');
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--dry-run') continue;
    if (!['--check-file', '--fixture-dir', '--now', '--pc'].includes(flag)) throw new Error('不明な引数 ' + flag);
    value(flag);
    i++;
  }
  const check = value('--check-file');
  if (check) {
    const text = fs.readFileSync(check, 'utf8');
    const missing = findMissingIdHeadings(text, { maxAgeHours: null });
    const invalid = findUnparsableHeadings(text);
    for (const t of missing) output(`${t.lineIndex + 1}行目 指示ID行なし ${t.heading}`);
    for (const t of invalid) output(`${t.lineIndex + 1}行目 解析不可 ${t.heading}`);
    return missing.length || invalid.length ? 2 : 0;
  }

  const pc = value('--pc') ?? resolvePcNumber();
  if (!/^\d{3}$/.test(pc)) throw new Error('自PC番号を --pc で指定してください');
  const config = { ...JSON.parse(fs.readFileSync(new URL('../config/order-format-guard.json', import.meta.url), 'utf8')), ...injected.config };
  const dir = value('--fixture-dir');
  const dry = argv.includes('--dry-run');
  const timestamp = value('--now');
  const now = timestamp ? Date.parse(timestamp) : Number(injected.now ?? Date.now());
  const at = new Date(now).toISOString();
  const io = dir ? fixtureDeps(dir, injected) : await driveDeps(injected);
  const stateFile = path.join(dir ?? path.join(HOME, '.claude', 'order-format-guard'), 'state.json');
  const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  async function notify(key, stamp, text) {
    if (state[key] === stamp) return;
    if (dry) return output('通知予定 ' + text);
    await io.inbox({ kind: 'info', forceKind: true, source: 'order-format-guard', dedupeKey: `order-format-guard:${key}:${stamp}`, text });
    state[key] = stamp;
    writeAtomic(stateFile, JSON.stringify(state, null, 2) + '\n');
  }

  // 1ファイルの失敗で他PCの修正や見張りを止めない。
  let code = 0;
  async function attempt(label, run) {
    try { await run(); } catch (error) {
      code = 1;
      (injected.stderr ?? console.error)(label, error.message);
    }
  }
  if (!dry) await attempt('心拍', () => io.write(heartbeat(pc), JSON.stringify({ pc, at }) + '\n'));
  for (const peer of config.peers) {
    if (peer === pc) continue;
    await attempt(heartbeat(peer), async () => {
      const { text } = await io.read(heartbeat(peer));
      let last;
      try { last = JSON.parse(text).at; } catch { /* 空・破損は心拍なし */ }
      if (statusStale(Date.parse(last), now, config.peerStaleMinutes)) {
        await notify('peer-' + peer, last || 'missing', `guard 停止（${peer}） 最終心拍 ${last || 'なし'}`);
      } else if (!dry && state['peer-' + peer] === 'missing') {
        delete state['peer-' + peer];
        writeAtomic(stateFile, JSON.stringify(state, null, 2) + '\n');
      }
    });
  }
  const invalidHeadings = [];
  for (const target of config.pcs) {
    await attempt(target, () => inspectOrder(target, { io, now, config, dry, output, notify, invalidHeadings }));
  }
  if (invalidHeadings.length) {
    // 行の移動やPCの走査順で同じ集合を再通知しない。
    const keys = new Set(invalidHeadings.map(({ pc, heading }) => pc + ':' + heading));
    const key = 'headings-' + hash(JSON.stringify([...keys].sort()));
    const rows = invalidHeadings.map(({ pc, lineIndex, heading }) => `PC=${pc} ${lineIndex + 1}行目 ${heading}`);
    await attempt('解析不能通知', () => notify(key, 'invalid', ['指示見出しを解析できません', ...rows].join('\n')));
  }
  await attempt('order-pickup-status.md', async () => {
    const { modifiedMs } = await io.read('order-pickup-status.md');
    if (!statusStale(modifiedMs, now, config.statusStaleMinutes)) return;
    const stamp = Number.isFinite(modifiedMs) ? new Date(modifiedMs).toISOString() : 'なし';
    await attempt('停止通知', () => notify('pickup', stamp, `見張り停止（order-pickup-watch） 最終更新 ${stamp}`));
    if (dry) output('order-pickup-watch 代行予定');
    else await io.runPickupWatch();
  });
  return code;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await runCli(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
