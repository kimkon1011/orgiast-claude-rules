import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { backgroundSpawnOptions } from './background-spawn.mjs';
import { isEntry } from '../is-entry.mjs';

const syncLimit = 60_000;
const refreshLimit = 5 * 60_000; // 一覧取得に150秒以上かかる環境にも余裕を持たせる。
// 取り直し1回分までに限定し、新しい予約が見えない期間を延ばさない。
export const taskMaxAge = refreshLimit;
const stateFile = dir => path.join(dir, 'tasks.json');
const lockFile = dir => path.join(dir, 'refresh.lock');

function readState(dir) {
  try { return JSON.parse(fs.readFileSync(stateFile(dir), 'utf8')) ?? {}; }
  catch { return {}; }
}

function save(dir, state) {
  const tmp = stateFile(dir) + '.' + randomUUID();
  try {
    fs.mkdirSync(dir, { recursive:true });
    fs.writeFileSync(tmp, JSON.stringify(state), { mode:0o600 });
    fs.renameSync(tmp, stateFile(dir));
  } catch { try { fs.unlinkSync(tmp); } catch {} }
}

function query(dir, previous, background, { execFile = execFileSync, taskNow = Date.now }) {
  const start = taskNow();
  const run = () => execFile('schtasks.exe', ['/query','/fo','csv','/v'], {
    windowsHide:true, timeout:background ? refreshLimit : syncLimit,
  });
  const timeout = e => e?.code === 'ETIMEDOUT' || /ETIMEDOUT|timed out/i.test(String(e?.message));
  let retried = false;
  try {
    let output;
    try { output = run(); }
    catch (e) {
      if (background || e.code === 'ENOENT' || timeout(e)) throw e;
      retried = true;
      output = run();
    }
    const capturedAt = taskNow(), duration = capturedAt - start;
    save(dir, { status:'success', attemptedAt:start, capturedAt, duration,
      slow:background && duration > syncLimit, csv:Buffer.from(output).toString('base64') });
    return output;
  } catch (e) {
    const expired = timeout(e);
    save(dir, { ...previous, attemptedAt:start, duration:taskNow()-start,
      status:expired ? 'timeout' : 'error', slow:background || (expired && !retried) });
    // 従来どおり、再試行自体の失敗は未確認として扱う。
    if (expired && !retried) e.schtasksTimeout = true;
    throw e;
  }
}

function release(dir, token) {
  try {
    if (fs.readFileSync(lockFile(dir), 'utf8') === token) fs.unlinkSync(lockFile(dir));
  } catch {}
}

export function refreshTasks(dir, token, deps = {}) {
  try {
    if (fs.readFileSync(lockFile(dir), 'utf8') !== token) return;
    const state = readState(dir);
    if (state.slow) query(dir, state, true, deps);
  } finally { release(dir, token); }
}

function startRefresh(dir, launch = spawn) {
  const token = randomUUID();
  try {
    // 子が異常終了した場合だけ、取得上限と起動猶予を過ぎたロックを回収する。
    const lock = lockFile(dir);
    if (fs.existsSync(lock) && Date.now()-fs.statSync(lock).mtimeMs > refreshLimit + syncLimit)
      fs.unlinkSync(lock);
    fs.writeFileSync(lock, token, { flag:'wx', mode:0o600 });
    const child = launch(process.execPath, [fileURLToPath(import.meta.url), dir, token], {
      ...backgroundSpawnOptions('win32'), stdio:'ignore',
    });
    child.once('error', () => release(dir, token));
    child.unref();
  } catch { release(dir, token); }
}

export function taskList(home, deps) {
  const dir = path.join(home, '.claude', 'send-consistency');
  const state = readState(dir);
  if (state.slow !== true || !['success','timeout','error'].includes(state.status)) return query(dir, state, false, deps);
  startRefresh(dir, deps.spawnRefresh);
  const age = (deps.taskNow ?? Date.now)() - state.capturedAt;
  const output = typeof state.csv === 'string' ? Buffer.from(state.csv, 'base64') : null;
  if (!(age >= 0 && age <= taskMaxAge && output?.length && output.toString('base64') === state.csv))
    throw Object.assign(Error(), { schtasksTimeout:true });
  (deps.warn ?? console.error)(`タスク一覧は ${Math.floor(age / 60000)} 分前の保存を使用`);
  return output;
}

if (isEntry(import.meta.url) && process.platform === 'win32') {
  refreshTasks(process.argv[2], process.argv[3]);
}
