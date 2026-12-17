// Ledger reservation for the Gmail approval gate. Only imports from lib/send-ledger.mjs
// (no adapters) to avoid the cycle:
//   lib/send-ledger-adapters.mjs -> mail-send-approval-gate.mjs -> send-ledger.mjs -> adapters
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyservePcId } from '../keyserve-auth.mjs';
import { emptyLedger, findLedgerApproval, renderStatus, transition } from './send-ledger.mjs';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const iso = now => new Date(now).toISOString();
const root = fileURLToPath(new URL('../../', import.meta.url));
const reports = path.join('G:', '.shortcut-targets-by-id', '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi', 'gb-reports');

export function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content, { mode: 0o600 });
  fs.renameSync(temp, file);
}

function loadLedger(dir) {
  try { const state = readJson(path.join(dir, 'state.json')); if (!state.items || state.version !== 1) throw Error('台帳形式不正'); return state; }
  catch (e) { if (e.code !== 'ENOENT') throw e; return emptyLedger(); }
}

async function withLedgerLock(dir, fn) {
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, 'state.lock');
  let fd;
  try { fd = fs.openSync(lock, 'wx'); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const recovery = `${lock}.recovery`;
    let recoveryFd;
    try {
      recoveryFd = fs.openSync(recovery, 'wx');
      let dead = false;
      try {
        const owner = readJson(lock);
        if (Number.isSafeInteger(owner.pid) && owner.pid > 0) {
          try { process.kill(owner.pid, 0); } catch (probe) { dead = probe.code === 'ESRCH'; }
        }
      } catch { /* An incomplete lock is not proof that its owner died. */ }
      if (!dead) throw Error('送信台帳を別の実行が更新中です（state.lock）');
      fs.renameSync(lock, `${lock}.abandoned.${Date.now()}.${process.pid}`);
      fd = fs.openSync(lock, 'wx');
    } finally {
      if (recoveryFd !== undefined) { fs.closeSync(recoveryFd); fs.unlinkSync(recovery); }
    }
  }
  fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: iso(new Date()) }));
  try { return await fn(); } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

export function ledgerDirectory({ home = process.env.ORGIAST_HOME || os.homedir(), env = process.env } = {}) {
  return env.SEND_LEDGER_HOME || path.join(home, '.claude', 'send-ledger');
}

export function loadConfig() {
  const optional = url => { try { return readJson(url); } catch (error) { if (error.code !== 'ENOENT') throw error; return {}; } };
  return { ...readJson(new URL('../../config/send-ledger.json', import.meta.url)),
    ...readJson(new URL('../../config/send-approval-gate.json', import.meta.url)),
    internalRecipients: readJson(new URL('../../config/internal-senders.json', import.meta.url)),
    staffAddresses: optional(new URL('../../config/staff-addresses.json', import.meta.url)) };
}

function assertHost(home, cfg) {
  const fleet = readJson(path.join(root, 'fleet-pc-map.json')), pc = keyservePcId(home), row = fleet[pc];
  if (![row?.remoteName, ...(row?.aliases || [])].some(name => String(name).includes(cfg.hostPC))) {
    throw Error(`台帳の更新・送信はホストPC ${cfg.hostPC} で実行してください。他の席はrequestを使用します。`);
  }
}

function shared(name) {
  if (!fs.existsSync(reports)) throw Error('Drive共有gb-reportsが利用できません');
  const resolved = path.resolve(reports, ...name.split('/'));
  if (!resolved.startsWith(path.resolve(reports) + path.sep)) throw Error('共有パス範囲外');
  return resolved;
}

async function saveLedger(state, now, { home, dir, cfg }) {
  assertHost(home, cfg);
  const text = JSON.stringify(state, null, 2) + '\n', status = renderStatus(state, now);
  writeAtomic(path.join(dir, 'state.json'), text);
  writeAtomic(path.join(dir, 'status.md'), status);
  writeAtomic(shared(`${cfg.folderName}/state.json`), text);
  writeAtomic(shared(`${cfg.folderName}/status.md`), status);
}

export async function reserveApprovals(ids, { home = process.env.ORGIAST_HOME || os.homedir(), dir = ledgerDirectory({ home }),
  deps, cfg = loadConfig(), now = iso(new Date()) } = {}) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) throw Error('1つの台帳承認を複数の送信には使用できません');
  return withLedgerLock(dir, async () => {
    const state = loadLedger(dir);
    const entries = ids.map(entryId => findLedgerApproval({ ledger: state, entryId }));
    if (entries.some(e => !e)) throw Error('送信台帳の承認は別の実行が使用済みです');
    for (const entry of entries) state.items[entry.id] = transition(entry, 'executing', '既存Gmail経路への送信許可を予約済み', now, { sendAttemptAt: iso(now) });
    if (deps?.save) await deps.save(state, now);
    else await saveLedger(state, now, { home, dir, cfg });
  });
}
