#!/usr/bin/env node
// Snapshot save/restore for nightly VSCode restart.
// save <file>: writes live, unclosed, non-empty sessions to JSON.
// restore <file>: reopens each session via vscode:// URI, waits for bridge.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { fixedWorkspace, listWindows, isCorrectWindow } from './lib/vscode-fixed-workspace.mjs';
import { agentsFromRegistry, hasConversation, resolveCodeCli } from './reopen-lost-sessions.mjs';
import { liveSessions, pidAlive as isAlive, pidIsSessionProcess as checkProcess } from './lib/process-hygiene.mjs';
import { recordClosed, recordReopened } from './closed-sessions-ledger.mjs';
import { readPinnedSessions } from './lib/pinned-sessions.mjs';
import { purge } from './purge-sessions.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const BASE = path.join(os.homedir(), '.claude');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { if (e.code === 'ENOENT' && fallback !== undefined) return fallback; throw e; }
}

function closedIds(base) {
  const ledger = readJson(path.join(base, 'closed-sessions.json'), { ids: [] });
  if (!Array.isArray(ledger.ids)) throw Error('Invalid closed ledger');
  return new Set(ledger.ids);
}

// Read transcript rows for a session, return { hasConversation, cwd }.
function transcriptInfo(base, id) {
  const projects = path.join(base, 'projects');
  let dirs = [];
  try { dirs = fs.readdirSync(projects, { withFileTypes: true }); } catch { return null; }
  for (const dir of dirs) {
    if (!dir.isDirectory() || dir.name === '_deleted-backup') continue;
    const file = path.join(projects, dir.name, `${id}.jsonl`);
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    const rows = raw.split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
    const last = key => rows.findLast(row => row[key])?.[key];
    return {
      cwd: last('cwd'),
      hasConversation: hasConversation(rows),
    };
  }
  return null;
}

// --- save ---
export function saveSnapshot(file, { base = BASE, dryRun = false } = {}) {
  const pinned = readPinnedSessions(base);
  const fixed = new Set(pinned.map(row => row.sessionId));
  const pidAlive = liveSessions(base);
  let aliveIds;
  if (pidAlive.size > 0) {
    aliveIds = new Set(pidAlive.keys());
  } else {
    const sessionsDir = path.join(base, 'sessions');
    try {
      aliveIds = agentsFromRegistry(sessionsDir);
    } catch (e) {
      if (e.code === 'ENOENT') {
        aliveIds = new Set();
      } else {
        throw e;
      }
    }
  }
  const closed = closedIds(base);
  const sessions = [];
  for (const id of aliveIds) {
    if (fixed.has(id) || closed.has(id)) continue;
    const info = transcriptInfo(base, id);
    if (!info) continue;
    if (!info.hasConversation) continue;
    if (!info.cwd) continue;
    sessions.push({ sessionId: id, cwd: info.cwd });
  }
  for (const { sessionId, cwd } of pinned) sessions.push({ sessionId, cwd, pinned: true });
  if (dryRun) {
    const result = { count: sessions.length, sessions };
    console.log(JSON.stringify(result));
    return result;
  }
  const snapshot = { version: 1, at: new Date().toISOString(), sessions };
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2));
  fs.renameSync(tmp, file);
  const result = { count: sessions.length };
  console.log(JSON.stringify(result));
  return result;
}

// --- restore ---
export async function restoreSnapshot(file, { base = BASE, codeCli, spawn = spawnSync, wait = sleep, now = Date.now,
  bootTime = Date.now() - os.uptime() * 1000, pidIsSessionProcess = checkProcess,
  pidAlive = isAlive, fixedWorkspacePath = null, listWorkspaceWindows = listWindows, dryRun = false, ensureOnly = false } = {}) {
  const snapshot = ensureOnly ? { version: 1, sessions: [] } : readJson(file);
  if (snapshot.version !== 1 || !Array.isArray(snapshot.sessions)) throw Error('Invalid reload snapshot');
  const pinned = readPinnedSessions(base);
  const fixed = new Set(pinned.map(row => row.sessionId));
  const regular = snapshot.sessions.filter(row => !fixed.has(row.sessionId || row.id));
  const connected = [];
  const failed = [];
  if (dryRun) {
    const result = { connected, failed, planned: [...regular.map(row => row.sessionId || row.id), ...fixed] };
    console.log(JSON.stringify(result));
    return result;
  }
  // 生存は毎回確認し、重い開始時刻の照合だけを今回の復元内で共有する。
  const verified = new Map();
  const find = (id, requiredPid) => findLiveSession(base, id, pidAlive, requiredPid, bootTime, (pid, startedAt) => {
    const key = pid + ':' + startedAt;
    if (!verified.has(key)) verified.set(key, pidIsSessionProcess(pid, startedAt));
    return verified.get(key);
  });
  let cli = codeCli;
  if (regular.length && !cli) {
    try { cli = resolveCodeCli(); }
    catch (error) {
      if (!pinned.length) throw error;
      for (const row of regular) failed.push({ id: row.sessionId || row.id, error: error.message });
    }
  }

  for (const session of cli ? regular : []) {
    const id = session.sessionId || session.id;
    const start = now();
    if (!id || !session.cwd) { failed.push({ id, error: 'missing id or cwd' }); continue; }
    try {
      // Open the folder window first
      const openTarget = fixedWorkspacePath || session.cwd;
      const openMode = fixedWorkspacePath ? ' ' : ' --reuse-window ';
      const psScript = `& '${cli.replace(/'/g, "''")}'${openMode}'${openTarget.replace(/'/g, "''")}'`;
      const r1 = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
      if (r1.error) throw Error(`code --reuse-window failed: ${r1.error.message}`);
      await wait(2000);

      // Open the session URI
      const uri = 'vscode://anthropic.claude-code/open?session=' + encodeURIComponent(id);
      const r2 = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        `& '${cli.replace(/'/g, "''")}' --reuse-window --open-url '${uri.replace(/'/g, "''")}'`],
        { encoding: 'utf8', windowsHide: true, timeout: 60000 });
      if (r2.error) throw Error(`code --open-url failed: ${r2.error.message}`);
      await wait(1000);

      // Wait for bridge session to appear in sessions dir (max 90s)
      let found;
      const deadline = now() + 90_000;
      for (let elapsed = 0; elapsed <= 90; elapsed += 3) {
        if (now() >= deadline) break;
        const meta = find(id);
        if (meta?.bridgeSessionId) { found = meta; break; }
        await wait(3000);
      }

      if (!found) {
        // Retry once: open URI again
        const r3 = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          `& '${cli.replace(/'/g, "''")}' --reuse-window --open-url '${uri.replace(/'/g, "''")}'`],
          { encoding: 'utf8', windowsHide: true, timeout: 60000 });
        if (r3.error) throw Error(`retry code --open-url failed: ${r3.error.message}`);
        await wait(1000);

        const deadline2 = now() + 90_000;
        for (let elapsed = 0; elapsed <= 90; elapsed += 3) {
          if (now() >= deadline2) break;
          const meta = find(id);
          if (meta?.bridgeSessionId) { found = meta; break; }
          await wait(3000);
        }
      }

      if (found) {
        connected.push({ id, pid: found.pid, bridgeSessionId: found.bridgeSessionId, pinned: false, seconds: Math.floor((now() - start) / 1000) });
      } else {
        failed.push({ id, error: 'bridge session not found after 2 attempts' });
        // 復元できないセッションは closed-sessions.json に追加し、
        // 次回のスナップショットから除外して毎晩の再試行を防ぐ
        try {
          recordClosed(id, path.join(base || BASE, 'closed-sessions.json'));
        } catch (e) {
          // recordClosed failure is non-fatal
        }
      }
    } catch (e) {
      failed.push({ id, error: e.message });
      try {
        recordClosed(id, path.join(base || BASE, 'closed-sessions.json'));
      } catch (e2) {
        // recordClosed failure is non-fatal
      }
    }
  }

  if (fixedWorkspacePath && regular.length && cli) {
    try {
      const windows = listWorkspaceWindows();
      if (!windows.length || !windows.every(isCorrectWindow)) {
        const r = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          "& '" + cli.replace(/'/g, "''") + "' '" + fixedWorkspacePath.replace(/'/g, "''") + "'"],
          { encoding: 'utf8', windowsHide: true, timeout: 60000 });
        if (r.error) throw r.error;
      }
    } catch (e) {
      console.error('fixed workspace verification failed: ' + e.message);
    }
  }
  for (const row of pinned) {
    const outcome = await restorePinned(row, { base, spawn, wait, now, find, ensureOnly });
    (outcome.error ? failed : connected).push(outcome);
  }
  const result = { connected, failed };
  console.log(JSON.stringify(result));
  return result;
}

export function ensurePinned(options = {}) {
  return restoreSnapshot(null, { ...options, ensureOnly: true });
}

function findLiveSession(base, sessionId, pidAlive, requiredPid, bootTime, verify) {
  const sessionsDir = path.join(base, 'sessions');
  let pending = null;
  let entries;
  try { entries = fs.readdirSync(sessionsDir); } catch { return null; }
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    try {
      const data = readJson(path.join(sessionsDir, entry));
      if (data.sessionId !== sessionId || !Number.isInteger(data.pid) || data.pid <= 0 ||
          (requiredPid && data.pid !== requiredPid) || !pidAlive(data.pid)) continue;
      if (data.startedAt != null && (data.startedAt < bootTime - 60_000 || !verify(data.pid, data.startedAt))) continue;
      if (data.bridgeSessionId) return data;
      pending = data;
    } catch { continue; }
  }
  return pending;
}

function hasTranscript(base, id) {
  const dir = path.join(base, 'projects');
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir, { withFileTypes: true }).some(entry =>
    entry.isDirectory() && entry.name !== '_deleted-backup' &&
    fs.statSync(path.join(dir, entry.name, id + '.jsonl'), { throwIfNoEntry: false })?.isFile());
}

function writePinnedAlert(base, failure, at) {
  const date = new Date(at);
  const pad = n => String(n).padStart(2, '0');
  const stamp = date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) + '-' +
    pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds());
  const dir = path.join(path.dirname(base), 'gb-reports');
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `ALERT-pinned-session-${stamp}.md`),
    `# 固定セッションの復元失敗\n\n- ID　${failure.id}\n- タイトル　${failure.title}\n- 段階　${failure.stage}\n` +
    `- 経過　${failure.seconds}秒\n- 確認した PID　${failure.pids.join(', ') || 'なし'}\n- 詳細　${failure.error}\n\n`);
}

async function restorePinned({ sessionId: id, title }, { base, spawn, wait, now, find, ensureOnly }) {
  const start = now(), deadline = start + 900_000;
  const seconds = () => Math.floor((now() - start) / 1000);
  const pids = new Set();
  const details = { pinned: true };
  let stage = '記録なし', nextOpen = start + 90_000, openError;
  const open = () => {
    const uri = 'vscode://anthropic.claude-code/open?session=' + encodeURIComponent(id);
    const result = spawn('explorer.exe', [uri], { windowsHide: true, timeout: Math.max(1, Math.min(30_000, deadline - now())) });
    // explorer は URI の受け渡しに成功しても 1 を返す。
    if (result?.error) throw result.error;
  };
  try {
    if (!hasTranscript(base, id)) {
      let restored = purge({ base, restore: id });
      while (restored.skipped === 'locked' && now() < deadline && !hasTranscript(base, id)) {
        await wait(Math.min(3000, deadline - now()));
        if (hasTranscript(base, id)) break;
        restored = purge({ base, restore: id });
      }
      if (!hasTranscript(base, id)) throw Error(restored.skipped || stage);
    }
    if (!recordReopened(id, path.join(base, 'closed-sessions.json'))) details.warning = 'closed 台帳の解除に失敗';
    stage = 'プロセスなし';
    let initial = true;
    while (now() < deadline) {
      let meta = find(id);
      if (!meta) stage = 'プロセスなし';
      if (meta) {
        pids.add(meta.pid);
        stage = 'bridge なし';
        if (meta.bridgeSessionId) {
          if (!(ensureOnly && initial)) {
            stage = '前面化後に消えた';
            open();
            if (now() + 10_000 > deadline) throw Error('前面化の確認期限を超過');
            await wait(10_000);
            meta = find(id, meta.pid);
            if (!meta?.bridgeSessionId) throw Error(stage);
          }
          return { id, pid: meta.pid, bridgeSessionId: meta.bridgeSessionId, ...details, seconds: seconds() };
        }
      } else if (now() >= nextOpen) {
        nextOpen = now() + 150_000;
        try { open(); openError = null; }
        catch (error) { openError = error.message; }
      }
      initial = false;
      const nextCheck = meta ? deadline : Math.min(deadline, nextOpen);
      await wait(Math.max(0, Math.min(3000, nextCheck - now())));
    }
    throw Error(stage === 'プロセスなし' && openError ? stage + '（' + openError + '）' : stage);
  } catch (error) {
    const failure = { id, title, ...details, error: error.message, stage, seconds: seconds(), pids: [...pids] };
    try { writePinnedAlert(base, failure, now()); }
    catch (e) { failure.alertError = e.message; }
    return failure;
  }
}

// --- CLI ---
async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const file = args[1];
  const dryRun = args.includes('--dry-run');
  const outIndex = args.indexOf('--out');
  const outFile = outIndex >= 0 ? args[outIndex + 1] : null;

  if (outIndex >= 0 && !outFile) {
    console.error('--out requires a file path');
    process.exitCode = 1;
    return;
  }

  const writeResult = result => {
    if (outFile) fs.writeFileSync(outFile, JSON.stringify(result), 'utf8');
  };

  if (cmd === 'save' && file) {
    writeResult(saveSnapshot(file, { dryRun }));
  } else if (cmd === 'restore' && file) {
    const initial = readJson(file);
    const fixedWorkspacePath = dryRun || (initial.version === 1 && Array.isArray(initial.sessions) && initial.sessions.length === 0)
      ? null : fixedWorkspace();
    const result = await restoreSnapshot(file, { fixedWorkspacePath, dryRun });
    writeResult(result);
    if (result.failed.length > 0) process.exitCode = 2;
  } else if (cmd === 'ensure-pinned') {
    const result = await ensurePinned({ dryRun });
    writeResult(result);
    if (result.failed.length > 0) process.exitCode = 2;
  } else {
    console.error('Usage: reload-snapshot.mjs save <file> [--dry-run] [--out <file>]');
    console.error('       reload-snapshot.mjs restore <file> [--dry-run] [--out <file>]');
    console.error('       reload-snapshot.mjs ensure-pinned [--dry-run] [--out <file>]');
    process.exitCode = 1;
  }
}

if (isEntry(import.meta.url)) { await main(); }
