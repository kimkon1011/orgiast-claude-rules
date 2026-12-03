import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
export const homeDefault = () => process.env.ORGIAST_HOME || os.homedir();
export const queueDir = home => path.join(home, '.claude/usage-reset-resume');
export const limitError = text => /usage_limit|rate_limit|(?:HTTP\s*|status[=: ]*)429\b|You've hit your limit|usage limit|rate limit/i.test(String(text));
export function resetFromText(text, now = Date.now()) {
  const iso = /(?:resets?(?:_at|At)?|retry_at)["'\s:=]+(\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d))/i.exec(text);
  if (iso && Number.isFinite(Date.parse(iso[1]))) return new Date(Date.parse(iso[1])).toISOString();
  const after = /retry[-_ ]after["'\s:=]+(\d+(?:\.\d+)?)/i.exec(text);
  return after ? new Date(now + Math.max(1, Number(after[1])) * 1000).toISOString() : null;
}
export function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}
export function enqueueLimit(job, { home = homeDefault(), now = Date.now() } = {}) {
  if (!limitError(job.error || '')) return null;
  const id = createHash('sha256').update(JSON.stringify([job.executable, job.prompt, job.cwd, job.account || 'local'])).digest('hex').slice(0, 24);
  const file = path.join(queueDir(home), `${id}.json`);
  let old; try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (old?.state === 'pending' || old?.state === 'running') return old;
  const record = { id, kind: 'auto-session', executable: job.executable, prompt: job.prompt, cwd: job.cwd,
    historyCwd: job.historyCwd || job.cwd, timeoutMs: job.timeoutMs || 20 * 60000, account: job.account || 'local', resumeSessionId: job.resumeSessionId || '',
    stoppedAt: new Date(now).toISOString(), resetAt: job.resetAt || resetFromText(job.error, now), state: 'pending', attempts: 0 };
  write(file, record);
  return record;
}
