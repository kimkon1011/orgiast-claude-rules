'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

function readPinnedSessions(base) {
  let raw;
  try { raw = fs.readFileSync(path.join(base, 'pinned-sessions.json'), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (data?.version !== 1 || !Array.isArray(data.sessions) ||
      !data.sessions.every(row => typeof row?.sessionId === 'string' && /^[\w-]+$/.test(row.sessionId)
        && typeof row.cwd === 'string' && row.cwd.trim() && typeof row.title === 'string' && row.title.trim())) {
    throw new Error('pinned-sessions.json の形式が不正です');
  }
  return [...new Map(data.sessions.map(row => [row.sessionId, row])).values()];
}

function pinnedIds(base) {
  return new Set(readPinnedSessions(base).map(row => row.sessionId));
}

function inWorkspace(cwd, roots) {
  const paths = /^(?:[a-z]:[\\/]|\\\\)/i.test(cwd) ? path.win32 : path.posix;
  return paths.isAbsolute(cwd) && roots.some(root => {
    if (!root || !paths.isAbsolute(root)) return false;
    const rel = paths.relative(root, cwd);
    return rel !== '..' && !rel.startsWith('..' + paths.sep) && !paths.isAbsolute(rel);
  });
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

async function findLiveSession(base, sessionId, alive = pidAlive, bootTime = Date.now() - os.uptime() * 1000) {
  const dir = path.join(base, 'sessions');
  let names;
  try { names = await fs.promises.readdir(dir); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  let live = null;
  for (const name of names) {
    if (!/^[1-9]\d*\.json$/.test(name)) continue;
    const pid = Number.parseInt(name, 10);
    let data;
    try { data = JSON.parse((await fs.promises.readFile(path.join(dir, name), 'utf8')).replace(/^\uFEFF/, '')); }
    catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) continue;
      throw error;
    }
    if (data?.sessionId !== sessionId || (data.pid != null && Number(data.pid) !== pid) || !alive(pid)) continue;
    if (data.startedAt != null && data.startedAt < bootTime - 60_000) continue;
    live = { pid, bridgeSessionId: data.bridgeSessionId || null };
    if (live.bridgeSessionId) break;
  }
  return live;
}

function writeEvent(base, log, row) {
  const line = JSON.stringify(row);
  log('pinned: ' + line);
  try {
    const dir = path.join(base, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'pinned-restore.log'), line + '\n');
  } catch (error) { log('pinned-restore.log 書き込み失敗: ' + error.message); }
}

async function restorePinned({ base, sessionId, open, log, signal, now = Date.now,
  find = findLiveSession, wait = ms => sleep(ms, undefined, { signal }) }) {
  const start = now();
  const deadline = start + 900_000;
  const uri = 'vscode://anthropic.claude-code/open?session=' + encodeURIComponent(sessionId);
  let pid = null, bridgeSessionId = null, sends = 0, nextSend = start;
  function record(event) {
    const time = now();
    const row = { at: new Date(time).toISOString(), sessionId, event, pid, bridgeSessionId,
      seconds: Math.floor((time - start) / 1000) };
    writeEvent(base, log, row);
    return row;
  }
  async function send(event) {
    let timer, cancel;
    try {
      const stop = new Promise(resolve => {
        cancel = () => resolve(false);
        timer = setTimeout(cancel, Math.max(0, deadline - now()));
        signal?.addEventListener('abort', cancel, { once: true });
      });
      const ok = await Promise.race([open(uri), stop]);
      if (!signal?.aborted) return record(ok ? event : event + '-failed');
    } catch (error) {
      if (signal?.aborted) return;
      log('pinned URI: ' + error.message);
      return record(event + '-failed');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  }
  try {
    while (!signal?.aborted && now() < deadline) {
      const live = await find(base, sessionId);
      if (signal?.aborted) return;
      if (now() >= deadline) break;
      pid = live?.pid ?? null;
      bridgeSessionId = live?.bridgeSessionId ?? null;
      if (bridgeSessionId) return send('foreground');
      if (!live && sends < 5 && now() >= nextSend) {
        nextSend = now() + 150_000;
        sends++;
        await send('open');
      }
      if (!signal?.aborted && now() < deadline) await wait(Math.min(5000, deadline - now()));
    }
    if (!signal?.aborted) return record(pid === null ? 'process-timeout' : 'bridge-timeout');
  } catch (error) {
    if (signal?.aborted) return;
    log('pinned: ' + error.message);
    return record('error');
  }
}

module.exports = { readPinnedSessions, pinnedIds, inWorkspace, findLiveSession, restorePinned };
