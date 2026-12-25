import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';

export const CHECK_LIMIT = 15 * 60_000;

export function listProcesses() {
  if (process.platform === 'win32') {
    const output = execFileSync(path.join(process.env.SystemRoot, 'System32', 'cscript.exe'),
      ['//nologo', '//E:JScript', fileURLToPath(new URL('./followup-processes.js', import.meta.url))],
      { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    return output.trim().split(/\r?\n/).filter(Boolean).map(line => {
      const [pid, parent, start, check] = line.split(' ');
      if (!/^\d{14}\.\d{6}[+-]\d{3}$/.test(start)) throw new Error('invalid process snapshot');
      return { pid: +pid, parent: +parent, start, check: check === '1' };
    });
  }
  const rows = [];
  for (const name of fs.readdirSync('/proc').filter(n => /^\d+$/.test(n))) {
    try {
      const stat = fs.readFileSync('/proc/' + name + '/stat', 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (fields[0] === 'Z') continue;
      const [, script, command] = fs.readFileSync('/proc/' + name + '/cmdline', 'utf8').split('\0');
      rows.push({ pid: +name, parent: +fields[1], start: fields[19],
        check: /^node(?:js)?$/.test(path.basename(fs.readFileSync('/proc/' + name + '/comm', 'utf8').trim())) && path.basename(script || '') === 'followup-ledger.mjs' && ['check', 'run'].includes(command) });
    } catch { /* process exited or inaccessible */ }
  }
  return rows;
}

function alive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (e) { if (e.code === 'ESRCH') return false; throw e; }
}

function descendants(rows, parent) {
  const tree = [parent];
  for (const node of tree) {
    for (const child of rows) {
      if (child.parent === node.pid && !tree.includes(child) &&
          child.start.localeCompare(node.start, 'en', { numeric: true }) >= 0) tree.push(child);
    }
  }
  return tree.slice(1);
}

function killVerified(targets, snapshot, kill) {
  if (!targets.length) return;
  const fresh = snapshot();
  for (const target of targets) {
    if (!fresh.some(n => n.pid === target.pid && n.start === target.start)) continue;
    try { kill(target.pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
  }
}

// SQLite serializes only the short compare/replace transaction. A crash
// releases the OS file lock, even during takeover by simultaneous starters.
export async function claimCheck(home, { snapshot = listProcesses, pid = process.pid, now = Date.now,
  exists = alive, kill = process.kill, wait = delay } = {}) {
  fs.mkdirSync(home, { recursive: true });
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const db = new DatabaseSync(path.join(home, 'check.sqlite'), { timeout: 15000 });
  try {
    db.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS owner(pid INTEGER, start TEXT, since INTEGER)');
    const old = db.prepare('SELECT * FROM owner').get();
    const nodes = snapshot();
    const me = nodes.find(n => n.pid === pid);
    if (!me) throw new Error('check process identity unavailable');
    if (old && exists(old.pid)) {
      const prior = nodes.find(n => n.pid === old.pid);
      if (!prior || prior.start === old.start) {
        if (now() - old.since < CHECK_LIMIT) return null;
        if (!prior?.check || prior.pid === pid) throw new Error('cannot verify old check');
        const victims = descendants(nodes, prior);
        killVerified([prior], snapshot, kill);
        killVerified(victims, snapshot, kill);
        for (let i = 0; i < 40 && exists(prior.pid); i++) await wait(50);
        if (exists(prior.pid)) throw new Error('old check still running');
      }
    }
    db.exec('DELETE FROM owner');
    db.prepare('INSERT INTO owner VALUES (?,?,?)').run(pid, me.start, now());
    db.exec('COMMIT');
    return () => {
      const cleanup = new DatabaseSync(path.join(home, 'check.sqlite'), { timeout: 5000 });
      try { cleanup.prepare('DELETE FROM owner WHERE pid=? AND start=?').run(pid, me.start); }
      finally { cleanup.close(); }
    };
  } finally { db.close(); }
}

export function checkChild(signal, { execute = execFile, snapshot = listProcesses, kill = process.kill } = {}) {
  return (file, args, { timeout, ...opts }) => new Promise((resolve, reject) => {
    signal.throwIfAborted();
    let stopped = false;
    let timer;
    const child = execute(file, args, { ...opts, killSignal: 'SIGKILL' }, (error, stdout, stderr) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (signal.aborted) reject(signal.reason);
      else resolve({ status: stopped ? 124 : error ? error.code ?? 1 : 0, stdout, stderr });
    });
    function stop() {
      if (stopped) return;
      stopped = true;
      // execFile's built-in timeout kills only the immediate child. Capture
      // fleet-mail and any other descendants before their parent disappears.
      let victims = [];
      try {
        const rows = snapshot();
        const root = rows.find(n => n.pid === child.pid && n.parent === process.pid);
        if (root) victims = descendants(rows, root);
      } catch { console.error('child process snapshot unavailable'); }
      child.kill('SIGKILL');
      try { killVerified(victims, snapshot, kill); }
      catch { console.error('child process cleanup unconfirmed'); }
    }
    timer = setTimeout(stop, timeout);
    signal.addEventListener('abort', stop, { once: true });
  });
}
