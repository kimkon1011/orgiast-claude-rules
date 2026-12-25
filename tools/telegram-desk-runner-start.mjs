import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { resolvePcNumber } from './lib/pc-number.mjs';
import { resolveFleetLabel } from './lib/fleet-label.mjs';
import { parseEnvText } from './env-kv.mjs';
import { isEntry } from './is-entry.mjs';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dirs = ['runner', 'src', 'config'];
const digest = data => createHash('sha256').update(data).digest('hex');
const stat = (io, file) => io.lstatSync(file, { throwIfNoEntry: false });

export function deskPc(env, home) {
  const hostname = env.COMPUTERNAME || os.hostname();
  const prefix = hostname.match(/^([0-9]{3})/)?.[1];
  if (prefix) return prefix;
  const mapped = resolvePcNumber({ env: {}, hostname });
  if (/^kim-?pc$/i.test(mapped)) return '000';
  if (/^[0-9]{3}$/.test(mapped)) return mapped;
  const label = resolveFleetLabel(home, { hostname });
  if (/^kim-?pc$/i.test(label)) return '000';
  return label.match(/^(?:作業用|カフェ用)?([0-9]{3})(?![0-9])/)?.[1] || '';
}

function config(io, repo) {
  const value = JSON.parse(io.readFileSync(path.join(repo, 'config/telegram-desk-runner.json'), 'utf8'));
  if (!Array.isArray(value.pcs)) throw Error('invalid pcs');
  return value;
}

function included(pc, settings) {
  return /^[0-9]{3}$/.test(pc) && pc !== '000' && settings.pcs.includes(pc);
}

// Reject links/junctions before walking or replacing any managed directory.
function directory(io, dir) {
  if (!stat(io, dir)) io.mkdirSync(dir, { recursive: true });
  if (!stat(io, dir).isDirectory()) throw Error('unsafe directory');
}

function version(io, dir) {
  return io.readFileSync(path.join(dir, 'VERSION.json'), 'utf8');
}

export function prepareCopy(io, source) {
  const raw = version(io, source);
  const { commit, files } = JSON.parse(raw);
  if (!commit || !files?.['runner/run.mjs']) throw Error('invalid VERSION');
  const payload = new Map();
  for (const name of new Set([...Object.keys(files), 'package.json'])) {
    if (name !== 'package.json' && !/^(runner|src|config)\/(?:[\w-]+\/)*[\w-]+\.(m?js|json)$/.test(name)) {
      throw Error('invalid file name');
    }
    let data = io.readFileSync(path.join(source, name));
    const hash = Object.hasOwn(files, name) ? files[name] : digest(data);
    if (digest(data) !== hash) {
      // Git on Windows can check JSON out as CRLF. Restore only verified bytes.
      data = Buffer.from(data.toString().replace(/\r\n/g, '\n'));
      if (digest(data) !== hash) throw Error('sha256');
    }
    payload.set(name, { data, hash });
  }
  payload.set('VERSION.json', { data: raw, hash: digest(raw) });
  return payload;
}

export function installCopy(io, app, payload) {
  directory(io, app);
  function prune(relative) {
    const dir = path.join(app, relative);
    directory(io, dir);
    for (const entry of io.readdirSync(dir, { withFileTypes: true })) {
      const name = relative + '/' + entry.name;
      if (entry.isDirectory()) prune(name);
      else if (!payload.has(name)) io.unlinkSync(path.join(app, name));
    }
  }
  for (const dir of dirs) prune(dir);
  for (const [name, { data, hash }] of payload) {
    const file = path.join(app, name);
    directory(io, path.dirname(file));
    if (stat(io, file)) io.unlinkSync(file);
    io.writeFileSync(file, data, { flag: 'wx' });
    if (digest(io.readFileSync(file)) !== hash) throw Error('sha256');
  }
}

export function executable(io, home, env) {
  const paths = (env.PATH || env.Path || '').split(path.delimiter).map(s => s.replace(/^"|"$/g, ''));
  const absolutePaths = paths.filter(p => path.isAbsolute(p));
  // (1) ~/.local/bin (2) PATH の各絶対パス（従来どおり）
  const found = [path.join(home, '.local/bin'), ...absolutePaths]
    .map(dir => path.join(dir, 'claude.exe'))
    .find(file => io.statSync(file, { throwIfNoEntry: false })?.isFile());
  if (found) return found;
  // (3) PATH の各絶対パス配下の node_modules/@anthropic-ai/claude-code/bin/claude.exe
  const npmBin = path.join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const fromPath = absolutePaths
    .map(dir => path.join(dir, npmBin))
    .find(file => io.statSync(file, { throwIfNoEntry: false })?.isFile());
  if (fromPath) return fromPath;
  // (4) env.APPDATA が絶対パスなら APPDATA/npm/node_modules/.../claude.exe
  const appData = env.APPDATA;
  if (appData && path.isAbsolute(appData)) {
    const fromAppData = path.join(appData, 'npm', npmBin);
    if (io.statSync(fromAppData, { throwIfNoEntry: false })?.isFile()) return fromAppData;
  }
  return undefined;
}

const forbidden = /^(WORKER_SECRET|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN)$/i;
const optional = ['DRIVE_VIEWER_EMAIL', 'RUNNER_SHARE_FOLDER_ID'];
export function childEnv(env, pc, values, exe) {
  const extra = {
    WORKER_URL: values.WORKER_URL, RUNNER_SECRET: values.RUNNER_SECRET,
    RUNNER_PC: pc, FOLLOWUP_PC: pc, RUNNER_EXECUTABLE: exe,
  };
  for (const key of optional) {
    if (values[key]?.trim()) extra[key] = values[key].trim();
  }
  const keep = Object.entries(env).filter(([key]) => !forbidden.test(key) &&
    !optional.includes(key.toUpperCase()) && !Object.hasOwn(extra, key.toUpperCase()));
  return { ...Object.fromEntries(keep), ...extra };
}

function logger(io, file) {
  return text => {
    if ((stat(io, file)?.size || 0) > 2 * 1024 * 1024) io.renameSync(file, file + '.1');
    io.appendFileSync(file, text);
  };
}

// Retain only a possible secret prefix across pipe reads, even for long lines.
function capture(stream, secrets, append) {
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    let text = pending + chunk;
    for (const secret of secrets) text = text.replaceAll(secret, '[REDACTED]');
    let keep = 0;
    for (const secret of secrets) {
      for (let n = Math.min(text.length, secret.length - 1); n > keep; n--) {
        if (text.endsWith(secret.slice(0, n))) { keep = n; break; }
      }
    }
    const end = text.length - keep;
    if (end) append(text.slice(0, end));
    pending = text.slice(end);
  });
  stream.on('end', () => { if (pending) append(pending); });
}

const commandOptions = { windowsHide: true, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] };
function childNames(pid) {
  const query = `$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | Select-Object -ExpandProperty Name`;
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], { ...commandOptions, windowsHide: true })
    .split(/\r?\n/).filter(Boolean);
}
function idle(pid, listChildren) {
  return listChildren(pid).every(name => /^conhost\.exe$/i.test(name));
}
function stopTree(pid) {
  execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { ...commandOptions, windowsHide: true });
}
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
}

const staleMs = 20 * 60_000;
function acquire(io, lock, now, isAlive, log) {
  const owner = JSON.stringify({ pid: process.pid, startedAt: now().toISOString(), id: randomUUID() });
  const expired = file => now().getTime() - stat(io, file).mtimeMs > staleMs;
  try {
    io.writeFileSync(lock, owner, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const previous = io.readFileSync(lock, 'utf8');
    let pid;
    try { pid = JSON.parse(previous)?.pid; } catch { /* Interrupted or in-progress write. */ }
    const validPid = Number.isSafeInteger(pid) && pid > 0;
    const active = () => !expired(lock) && (!validPid || isAlive(pid));
    if (active()) return null;
    // Serialize recovery so a second contender cannot unlink a new owner's lock.
    const recovery = lock + '.recover';
    try {
      io.mkdirSync(recovery);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!expired(recovery)) return null;
      io.rmdirSync(recovery);
      io.mkdirSync(recovery);
    }
    try {
      if (io.readFileSync(lock, 'utf8') !== previous || active()) return null;
      io.unlinkSync(lock);
      io.writeFileSync(lock, owner, { flag: 'wx' });
      log(`古いロックを引き取りました (pid=${validPid ? pid : '不明'})`);
    } finally { io.rmdirSync(recovery); }
  }
  return {
    heartbeat() {
      const fd = io.openSync(lock, 'r+');
      try {
        if (io.readFileSync(fd, 'utf8') !== owner) return false;
        const time = now();
        io.futimesSync(fd, time, time);
        return true;
      } finally { io.closeSync(fd); }
    },
    release() {
      if (stat(io, lock) && io.readFileSync(lock, 'utf8') === owner) io.unlinkSync(lock);
    },
  };
}

function monitor(io, poke, check) {
  const interval = setInterval(check, 300_000);
  // A concurrent invocation can request an early check. Only the owner restarts.
  let watcher;
  try {
    watcher = io.watch(poke, check);
    watcher.on('error', () => watcher.close());
  } catch { /* Periodic checks still work when file watching is unavailable. */ }
  return () => { clearInterval(interval); watcher?.close(); };
}

export async function startRunner({
  io = fs, repo = repoRoot, home = os.homedir(), env = process.env, nodeVersion = process.versions.node,
  pc = deskPc(env, home), launch = spawn, listChildren = childNames, stop = stopTree, isAlive = alive,
  now = () => new Date(), watch = monitor,
} = {}) {
  if (!pc || pc === '000' || !included(pc, config(io, repo))) return 0;
  const base = path.join(home, '.claude/telegram-desk-runner');
  const source = path.join(repo, 'telegram-desk-runner');
  const app = path.join(base, 'app');
  const lock = path.join(base, 'runner.lock');
  const poke = path.join(base, 'runner.poke');
  directory(io, base);
  const append = logger(io, path.join(base, 'run.log'));
  const log = message => append(`${now().toISOString()} ${message}\n`);
  let lease;
  try {
    lease = acquire(io, lock, now, isAlive, log);
    if (!lease) {
      try {
        if (version(io, source) !== version(io, app)) io.writeFileSync(poke, now().toISOString());
      } catch { /* The owner may still be installing its first copy. */ }
      return 0;
    }
    io.appendFileSync(poke, '');
    const keyFile = base + '.env';
    const values = io.existsSync(keyFile) ? parseEnvText(io.readFileSync(keyFile, 'utf8')) : {};
    if (!values.RUNNER_SECRET?.trim()) { log('鍵がまだ届いていません'); return 0; }
    const url = values.WORKER_URL;
    if (!url?.startsWith('https://') || !url.endsWith('/api/worker') ||
        !URL.canParse(url) || !new URL(url).pathname.endsWith('/api/worker')) {
      log('窓口のURLがまだ届いていません');
      return 0;
    }
    const [major, minor] = nodeVersion.split('.').map(Number);
    // 作業役は import.meta.main を使う（22.18 以上の 22 系か、24.2 以上）。古い版では何もせず終了してしまう。
    const nodeOk = (major === 22 && minor >= 18) || (major === 24 && minor >= 2) || major > 24;
    if (!nodeOk) { log(`Node.js 24.2 以上（または 22.18 以上の 22 系）が必要です。いまの版: ${nodeVersion}`); return 1; }
    const exe = executable(io, home, env);
    if (!exe) { log('claude.exe が見つかりません'); return 1; }
    const secrets = [values.RUNNER_SECRET, url, ...optional.map(key => values[key]?.trim()).filter(Boolean),
      ...Object.entries(env).filter(([k]) => forbidden.test(k) ||
        /^(RUNNER_SECRET|WORKER_URL)$/i.test(k) || optional.includes(k.toUpperCase()))
      .map(([, v]) => v).filter(Boolean)];
    let payload = prepareCopy(io, source);
    while (true) {
      const settings = config(io, repo);
      if (!included(pc, settings)) return 0;
      installCopy(io, app, payload);
      const child = launch(process.execPath, ['runner/run.mjs'], {
        cwd: app, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        env: childEnv(env, pc, values, exe),
      });
      for (const stream of [child.stdout, child.stderr]) capture(stream, secrets, append);
      const closed = new Promise(resolve => {
        child.once('error', () => log('作業役を起動できません'));
        child.once('close', code => resolve(code ?? 1));
      });
      let restart = false;
      let stopping = false;
      let deferred;
      const cancel = watch(io, poke, () => {
        if (stopping || child.exitCode != null || child.signalCode != null) return;
        try {
          if (!lease.heartbeat()) return;
          const enabled = included(pc, config(io, repo));
          if (enabled && version(io, source) === version(io, app)) {
            deferred = undefined;
            return;
          }
          const next = enabled && prepareCopy(io, source);
          if (!idle(child.pid, listChildren)) {
            const time = now().getTime();
            const action = enabled ? '更新' : '停止';
            if (deferred?.action !== action) deferred = { action, since: time, last: -Infinity };
            if (time - deferred.last >= 3_600_000) {
              log(`作業中のため${action}を見送り（${Math.floor((time - deferred.since) / 60_000)}分経過）`);
              deferred.last = time;
            }
            return;
          }
          stop(child.pid);
          stopping = true;
          restart = enabled;
          payload = next;
        } catch { log('更新確認に失敗しました。次回再試行します'); }
      });
      const code = await closed;
      cancel();
      if (!stopping) { log(`作業役が終了しました (code=${code})`); return code; }
      if (!restart) { log('対象外のため停止しました'); return 0; }
      log('作業役を更新します');
    }
  } catch (e) {
    log(e.message === 'sha256' ? 'SHA-256 が一致しません' : '作業役の起動準備に失敗しました');
    return 1;
  } finally { lease?.release(); }
}

if (isEntry(import.meta.url)) {
  try {
    if (process.argv[2] === '--target') {
      const pc = deskPc(process.env, os.homedir());
      console.log(pc ? `${included(pc, config(fs, repoRoot)) ? 'included' : 'excluded'}:${pc}` : 'unknown');
    } else process.exitCode = await startRunner();
  } catch { process.exitCode = 1; }
}
