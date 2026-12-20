import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

const HOUR = 3600000;
import { homeDefault, queueDir, limitError, resetFromText, write, enqueueLimit } from './lib/usage-resume-queue.mjs';
import { shouldSkipForPace } from './lib/pace-gate.mjs';
export { enqueueLimit, queueDir, limitError, resetFromText } from './lib/usage-resume-queue.mjs';
export async function resolveReset(job, { home = homeDefault() } = {}) {
  if (job.resetAt) return job.resetAt;
  // No guessed reset: use the existing authenticated plan-usage reader for this account only.
  if (!/^claude(?:\.exe|\.cmd)?$/i.test(path.basename(job.executable || ''))) return null;
  const { fetchClaudePlanUsage } = await import('./claude-plan-usage.mjs');
  const usage = await fetchClaudePlanUsage({ home, fetchImpl: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15000) }) });
  if (!usage?.available) return null;
  const windows = [Number(usage.fiveHour?.utilization) >= 97 ? usage.fiveHour : null, Number(usage.sevenDay?.utilization) >= 95 ? usage.sevenDay : null].filter(Boolean);
  const dates = windows.map(w => Date.parse(w.resetsAt || w.resetAt)).filter(Number.isFinite);
  return dates.length ? new Date(Math.max(...dates)).toISOString() : null;
}
export async function resumeJob(job, { home = homeDefault() } = {}) {
  if (job.kind !== 'auto-session') throw new Error('Unsupported job type');
  const { runChild } = await import('./auto-session.mjs');
  return runChild(job.executable, `${job.prompt}\n\n上限停止からの再開。元の依頼と成果物を再読し、済んだ作業を繰り返さない。この無人実行では社外送信・支払い・削除・契約を実施しない。`,
    job.cwd, job.historyCwd, job.timeoutMs, { home, headlessJob: 'usage-reset-resume', usageResume: true, ...(job.resumeSessionId ? { resumeSessionId: job.resumeSessionId } : {}) });
}
export async function notifyUnresumed(job, home) {
  const handoff = path.join(home, '.claude/fuwa-handoff', `stalled-usage-${job.id}.json`);
  write(handoff, { id: job.id, stoppedAt: job.stoppedAt, resetAt: job.resetAt || null, reason: job.lastReason || '上限待ち', nextAction: '再開状況と依頼台帳を照合' });
  const { addItem } = await import('./kim-inbox.mjs');
  return addItem(home, { kind: 'info', source: 'usage-reset-resume', dedupeKey: `usage-reset-resume:${job.id}`,
    text: `上限停止後6時間未再開。ジョブ ${job.id} / 停止 ${job.stoppedAt} / 再開予定 ${job.resetAt || 'リセット時刻取得待ち'}。原因 ${job.lastReason || '上限待ち'}。ふわの点検対象。` }, { drain: false, localOnly: true, lockWaitMs: 200 });
}
export async function tick({ home = homeDefault(), now = Date.now(), execute = resumeJob, reset = resolveReset, notify = notifyUnresumed } = {}) {
  const dir = queueDir(home); fs.mkdirSync(dir, { recursive: true });
  // A live owner is never killed or replaced. A dead owner can be reclaimed without deleting its record.
  const lock = path.join(dir, 'tick.lock');
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let pid; try { pid = Number(fs.readFileSync(lock, 'utf8')); } catch { return { locked: true }; }
    try { process.kill(pid, 0); return { locked: true }; } catch (e) { if (e.code !== 'ESRCH') return { locked: true }; }
    fs.renameSync(lock, `${lock}.stale-${now}`);
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch { return { locked: true }; }
  }
  const results = [];
  try {
    for (const name of fs.readdirSync(dir).filter(n => /^[a-f0-9]{24}\.json$/.test(n))) {
      const file = path.join(dir, name), job = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!['pending', 'running'].includes(job.state)) continue;
      if (job.state === 'running') {
        // Parent crash leaves unknown execution outcome: do not duplicate the job automatically.
        job.lastReason = '前回の実行結果未確認';
      } else {
        job.resetAt ||= await reset(job, { home });
        if (job.resetAt && Date.parse(job.resetAt) <= now && (!job.nextAttemptAt || Date.parse(job.nextAttemptAt) <= now)) {
          job.state = 'running'; job.attempts++; job.startedAt = new Date(now).toISOString(); write(file, job);
          try {
            const paceGate = shouldSkipForPace({ home, job: 'usage-reset-resume', detail: job.id });
            if (paceGate.skip) { job.state = 'pending'; job.lastReason = `pace-skip:${paceGate.why}`; write(file, job); continue; }
            const result = await execute(job, { home });
            const limited = limitError(`${result.stdout || ''}\n${result.stderr || ''}`);
            if (result.status === 'success' && !limited) { job.state = 'resumed'; job.resumedAt = new Date().toISOString(); }
            else { job.state = 'pending'; job.lastReason = limited ? '上限継続' : String(result.status || '再開失敗');
              if (limited) job.resetAt = resetFromText(`${result.stdout}\n${result.stderr}`, now); }
          } catch (error) { job.state = 'pending'; job.lastReason = String(error.code || '再開例外'); }
          job.nextAttemptAt = new Date(now + 5 * 60000).toISOString();
        }
      }
      if (job.state !== 'resumed' && now - Date.parse(job.stoppedAt) >= 6 * HOUR && !job.alertedAt) {
        try { await notify(job, home); job.alertedAt = new Date(now).toISOString(); delete job.notificationError; }
        catch (error) { job.notificationError = String(error.code || 'kim-inbox-write-failed'); }
      }
      write(file, job); results.push({ id: job.id, state: job.state, resetAt: job.resetAt, alerted: !!job.alertedAt, ...(job.notificationError ? { notificationError: job.notificationError } : {}) });
    }
    write(path.join(dir, 'heartbeat.json'), { at: new Date(now).toISOString(), results });
    return { results };
  } finally { fs.renameSync(lock, `${lock}.released-${now}-${process.pid}`); }
}
if (isEntry(import.meta.url)) tick().then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
