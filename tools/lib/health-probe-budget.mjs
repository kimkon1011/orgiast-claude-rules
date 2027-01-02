import fs from 'node:fs';
import { scriptName, usageOrigin } from './usage-origin.mjs';
import os from 'node:os';
import path from 'node:path';

export const probeDay = (now = Date.now()) => new Date(Number(now) + 9 * 3600000).toISOString().slice(0, 10).replaceAll('-', '');
const defaultFile = env => path.join(env.ORGIAST_HOME || os.homedir(), '.claude', 'health-probe-budget.json');
const numberOption = (value, fallback) => value === undefined || value === '' || !Number.isFinite(Number(value)) ? fallback : Number(value);
export const probeDailyCap = (env = process.env) => numberOption(env.ORGIAST_HEALTH_PROBE_DAILY_CAP, 100);
export const probeShareMin = (env = process.env) => numberOption(env.ORGIAST_HEALTH_PROBE_SHARE_MIN, 120);

// Windows can briefly deny access to recently written files and lock directories.
const transientLockError = error => ['EPERM', 'EACCES', 'EBUSY'].includes(error.code);
function retryTransient(operation) {
  for (let retries = 0; ; retries++) {
    try { return operation(); } catch (error) {
      if (!transientLockError(error) || retries >= 20) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

// All callers share a reservation file. Serialize read/modify/rename across processes.
function locked(file, fn, { lockTimeoutMs = 5000, staleLockMs = 30000 } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`, started = Date.now();
  for (;;) {
    try { fs.mkdirSync(lock); break; } catch (error) {
      if (error.code === 'EEXIST') {
        try {
          if (Date.now() - fs.statSync(lock).mtimeMs > staleLockMs) {
            fs.rmSync(lock, { recursive: true, force: true });
            continue;
          }
        } catch (statError) {
          if (statError.code !== 'ENOENT' && !transientLockError(statError)) throw statError;
        }
      } else if (!transientLockError(error)) {
        throw error;
      }
      if (Date.now() - started > lockTimeoutMs) throw new Error(`health probe budget lock timeout: ${file}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try { return fn(); } finally {
    try { retryTransient(() => fs.rmSync(lock, { recursive: true, force: true })); }
    catch (error) { console.error(`[probe-budget] ロック解放失敗: ${lock} (${error.code})`); }
  }
}
function readState(file, now) {
  let state;
  try { state = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { state = {}; }
  const day = probeDay(now);
  return { day, count: state.day === day ? Number(state.count) || 0 : 0,
    shared: state.day === day ? Number(state.shared) || 0 : 0,
    refused: state.day === day ? Number(state.refused) || 0 : 0,
    last: state.last && typeof state.last === 'object' ? state.last : {} };
}
function writeState(file, state) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const data = JSON.stringify(state) + '\n';
    retryTransient(() => fs.writeFileSync(tmp, data));
    retryTransient(() => fs.renameSync(tmp, file));
  } catch (error) {
    try { retryTransient(() => fs.rmSync(tmp, { force: true })); } catch {} // Preserve the write error.
    throw error;
  }
}
export function decideProbe({ provider, file, now = Date.now(), env = process.env, lockTimeoutMs, staleLockMs }) {
  file ||= defaultFile(env);
  try {
    return locked(file, () => {
      const state = readState(file, now), last = state.last[provider], cap = probeDailyCap(env);
      let decision;
      if (env.ORGIAST_HEALTH_PROBE_CYCLE !== '1' && last && last.ok === true && Number.isFinite(last.at)
        && now >= last.at && now - last.at < probeShareMin(env) * 60000) {
        state.shared++;
        decision = { action: 'share', last };
      } else if (cap > 0 && state.count >= cap) {
        state.refused++;
        decision = { action: 'refuse', cap, used: state.count };
      } else {
        state.count++;
        decision = { action: 'probe' };
      }
      writeState(file, state);
      return decision;
    }, { lockTimeoutMs, staleLockMs });
  } catch {
    console.error('[probe-budget] ロック取得失敗のため集約なしで実行');
    return { action: 'probe', lockError: true };
  }
}
export function recordProbeResult({ provider, ok, text = '', error = '', file = defaultFile(process.env), now = Date.now(), lockTimeoutMs, staleLockMs }) {
  try {
    return locked(file, () => {
      const state = readState(file, now);
      state.last[provider] = { at: Number(now), ok: Boolean(ok), text: String(text).slice(0, 200), error: String(error).slice(0, 200) };
      writeState(file, state);
    }, { lockTimeoutMs, staleLockMs });
  } catch {}
}

// null means proceed; shared/budget responses must not be recorded as API calls.
export function reportProbeDecision(decision, { provider, home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now() }) {
  if (decision.action === 'probe') return null;
  if (decision.action === 'share') {
    const { last } = decision;
    console.error(`[probe-shared] ${provider} は ${new Date(last.at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false })} JST の確認結果を共有（実呼び出しなし）`);
    if (last.ok) console.log(last.text || 'PONG');
    else console.error(last.error || '');
    return last.ok ? 0 : 1;
  }
  console.error(`[probe-budget] health_probe は1日上限 ${decision.cap} 件（${decision.used}件使用済み）に達したため実行しません。ORGIAST_HEALTH_PROBE_DAILY_CAP で変更可`);
  const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
  try {
    locked(ledger, () => {
      let rows = [];
      try { rows = fs.readFileSync(ledger, 'utf8').split(/\r?\n/); } catch {}
      const already = rows.some(line => {
        try { const row = JSON.parse(line.replace(/^\uFEFF/, '')); return row.status === 'probe_budget' && probeDay(Date.parse(row.t)) === probeDay(now); } catch { return false; }
      });
      if (!already) fs.appendFileSync(ledger, JSON.stringify({ t: new Date(now).toISOString(), ...usageOrigin({ callerScript: scriptName(process.argv[1]) }), provider: 'none', model: 'none', status: 'probe_budget', category: 'health_probe', cap: decision.cap, calls: decision.used }) + '\n');
    });
  } catch {}
  return 75;
}
