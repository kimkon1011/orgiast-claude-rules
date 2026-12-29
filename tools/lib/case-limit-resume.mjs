import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { backgroundSpawnOptions } from './background-spawn.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { shouldSkipForPace } from './pace-gate.mjs';

const HOUR = 3600_000;
const policy = () => { try { return JSON.parse(fs.readFileSync(new URL('../../config/auto-resume.json', import.meta.url), 'utf8')); } catch { return {}; } };
const read = file => { try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; } };
const json = file => { try { return JSON.parse(read(file)); } catch { return {}; } };
export function alive(pid) {
  if (!Number.isSafeInteger(Number(pid)) || Number(pid) <= 0) return false;
  try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
}
export function resetTime(log, stoppedAt) {
  const iso = [...log.matchAll(/(?:reset(?:s|At|_at)?|リセット)[^\r\n\d]*(\d{4}-\d\d-\d\d[T ][\d:.]+(?:Z|[+-]\d\d:\d\d))/gi)].at(-1);
  if (iso && Number.isFinite(Date.parse(iso[1]))) return Date.parse(iso[1]);
  const clock = [...log.matchAll(/resets?\s+(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*\(([^)]+)\)/gi)].at(-1);
  if (clock) {
    let hour = Number(clock[1]);
    if (clock[3]) hour = hour % 12 + (clock[3].toLowerCase() === 'pm' ? 12 : 0);
    try {
      const format = new Intl.DateTimeFormat('en-GB', { timeZone: clock[4], hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      for (let time = Math.floor(stoppedAt / 60_000) * 60_000; time <= stoppedAt + 25 * HOUR; time += 60_000) {
        if (format.format(time) === `${String(hour).padStart(2, '0')}:${clock[2] || '00'}`) return time;
      }
    } catch {}
  }
  return null;
}
export function discoverCases(root) {
  if (!fs.existsSync(root)) return [];
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const own = entries.some(e => e.name === 'run-cc.ps1') ? [root] : [];
  return [...own, ...entries.filter(e => e.isDirectory() && !e.isSymbolicLink() && !['.git', 'node_modules', 'work', 'archive', 'before'].includes(e.name)).flatMap(e => discoverCases(path.join(root, e.name)))];
}
export function processSnapshot() {
  if (process.platform !== 'win32') return execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', windowsHide: true }).split('\n').map(line => ({ pid: Number(line.trim().split(/\s+/)[0]), command: line }));
  const script = '$OutputEncoding = [Console]::OutputEncoding = [Text.Encoding]::UTF8; @(Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine) | ConvertTo-Json -Compress -Depth 3';
  const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  const normalized = raw.replace(/^\uFEFF/, '');
  let value;
  try { value = JSON.parse(normalized || '[]'); }
  catch (error) { throw new Error(`process snapshot JSON parse failed: ${error.message}; raw prefix: ${normalized.slice(0, 200)}`, { cause: error }); }
  return (Array.isArray(value) ? value : [value]).map(p => ({ pid: p.ProcessId, command: p.CommandLine || '' }));
}
export function launchCase(dir) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, 'run-cc.ps1')], { cwd: dir, ...backgroundSpawnOptions(), stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve({ pid: child.pid }); });
  });
}
export async function notifyStalledCase(home, item) {
  const { addItem } = await import('../kim-inbox.mjs');
  return addItem(home, item, { drain: false, localOnly: true, lockWaitMs: 200 });
}
export async function sweepCases({ home = os.homedir(), root = path.join(home, 'gb-reports'), now = Date.now(), dryRun = true,
  launch = launchCase, isAlive = alive, processes = processSnapshot, notify = notifyStalledCase, enabled = policy().caseLimitResume === true, cap = policy().caseLimitResumeCap || 4 } = {}) {
  if (!enabled) return [{ action: 'disabled' }];
  const results = [];
  // An unavailable process inventory is a reason to skip, never a reason to relaunch.
  let snapshot; try { snapshot = typeof processes === 'function' ? processes() : processes; } catch (error) { return [{ action: 'blocked', reason: 'process-inventory-unavailable', detail: error?.message || String(error) }]; }
  for (const dir of discoverCases(root)) {
    const progress = read(path.join(dir, 'progress.md')) + '\n' + read(path.join(dir, 'PROGRESS.md'));
    if (/\bDONE\b/i.test(progress) || fs.existsSync(path.join(dir, 'DONE.txt'))) continue;
    const status = read(path.join(dir, 'STATUS-LAUNCH.txt'));
    const logs = ['claude.log', 'claude.err', 'claude.err.log', 'err', 'EXIT.txt'].map(n => read(path.join(dir, n))).join('\n');
    if (!/(?:rate_limit|usage_limit_reached|\b429\b|hit your limit|usage limit|使用量.*上限)/i.test(status + '\n' + logs)) continue;
    const evidence = ['EXIT.txt', 'claude.log', 'claude.err', 'claude.err.log', 'err'].map(n => path.join(dir, n)).filter(p => fs.existsSync(p));
    if (!evidence.length) continue;
    const stoppedAt = fs.existsSync(path.join(dir, 'EXIT.txt')) ? fs.statSync(path.join(dir, 'EXIT.txt')).mtimeMs : Math.max(...evidence.map(p => fs.statSync(p).mtimeMs));
    const id = crypto.createHash('sha256').update(dir).digest('hex').slice(0, 20);
    const stateDir = path.join(home, '.claude/case-limit-resume');
    const stateFile = path.join(stateDir, `${id}.json`), state = json(stateFile);
    const pids = [...status.matchAll(/\bpid\s*[:=]\s*(\d+)/gi)].map(m => Number(m[1]));
    for (const name of ['PID.txt', 'pid.txt', 'claude.pid']) { const value = Number(read(path.join(dir, name)).trim()); if (value > 0) pids.push(value); }
    if (state.pid) pids.push(state.pid);
    const active = pids.some(isAlive) || snapshot.some(p => p.pid !== process.pid && String(p.command).replaceAll('\\', '/').toLowerCase().includes(dir.replaceAll('\\', '/').toLowerCase()));
    if (active) { results.push({ id, action: 'running-skip' }); continue; }
    // EXIT/log timestamp identifies an attempt. A new upper-limit exit is a new attempt.
    if (state.resumedFor === stoppedAt) { results.push({ id, action: 'already-launched' }); continue; }
    const resetAt = resetTime(logs + '\n' + status, stoppedAt);
    if (now - stoppedAt >= 6 * HOUR && !dryRun) {
      const handoff = path.join(home, '.claude/fuwa-handoff', `stalled-${id}.json`);
      fs.mkdirSync(path.dirname(handoff), { recursive: true });
      fs.writeFileSync(handoff, JSON.stringify({ id, caseDir: dir, stoppedAt: new Date(stoppedAt).toISOString(), resetAt: resetAt === null ? null : new Date(resetAt).toISOString(), reason: 'upper-limit-stall-over-six-hours', nextAction: '再開状況と依頼台帳を照合' }, null, 2));
      try {
        await notify(home, { kind: 'info', source: 'usage-reset-resume', dedupeKey: `case-limit-resume:${id}:${stoppedAt}`,
          text: `上限停止後6時間未再開。案件 ${dir} / 停止 ${new Date(stoppedAt).toISOString()} / 再開予定 ${resetAt === null ? 'リセット時刻取得待ち' : new Date(resetAt).toISOString()}。ふわ用ファイル: ${handoff}` });
      } catch (error) {
        const notificationError = String(error.code || 'kim-inbox-write-failed');
        fs.writeFileSync(handoff, JSON.stringify({ ...json(handoff), notificationError }, null, 2));
        results.push({ id, action: 'notification-failed', reason: notificationError });
      }
    }
    if (resetAt === null || now < resetAt || now < Number(state.retryAt || 0)) { results.push({ id, action: 'waiting', resetAt, handoff: now - stoppedAt >= 6 * HOUR }); continue; }
    if (results.filter(row => row.action === 'resumed').length >= cap) { results.push({ id, action: 'capacity-wait' }); continue; }
    if (dryRun) { results.push({ id, action: 'would-resume', resetAt, handoff: now - stoppedAt >= 6 * HOUR }); continue; }
    fs.mkdirSync(stateDir, { recursive: true });
    const lock = path.join(stateDir, `${id}.lock`);
    try { fs.mkdirSync(lock); } catch {
      const owner = json(path.join(lock, 'owner.json'));
      if (now - fs.statSync(lock).mtimeMs < 120000 || (owner.pid && isAlive(owner.pid))) { results.push({ id, action: 'locked' }); continue; }
      try { fs.renameSync(lock, `${lock}.stale-${now}-${process.pid}`); fs.mkdirSync(lock); }
      catch { results.push({ id, action: 'locked' }); continue; }
    }
    fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, at: now }));
    try {
      // Check persisted state again while holding the exclusive lock.
      const latest = json(stateFile);
      if (latest.resumedFor === stoppedAt || (latest.pid && isAlive(latest.pid))) { results.push({ id, action: 'already-launched' }); continue; }
      const paceGate = shouldSkipForPace({ home, job: 'case-limit-resume', detail: id });
      if (paceGate.skip) { results.push({ id, action: 'pace-skip', reason: paceGate.why }); continue; }
      const result = await launch(dir);
      if (!Number.isSafeInteger(result.pid) || result.pid <= 0) throw new Error('no pid');
      fs.writeFileSync(stateFile, JSON.stringify({ id, pid: result.pid, resumedFor: stoppedAt, resumedAt: now }));
      results.push({ id, action: 'resumed', pid: result.pid });
    } catch {
      fs.writeFileSync(stateFile, JSON.stringify({ id, retryAt: now + HOUR, launchFailedAt: now }));
      results.push({ id, action: 'launch-failed' });
    } finally { fs.renameSync(lock, `${lock}.finished-${now}-${process.pid}`); }
  }
  return results;
}
