import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { updateLlmState } from './lib/llm-state.mjs';

export const FUWA_DEADLINE_MS = 30 * 60_000;
export const FUWA_RESULT = { provider: 'fuwa', model: 'claude-max (fuwa)', lane: 'fuwa' };
export const FUWA_PENDING_MESSAGE = '[fuwa] jp_reply_draft をふわへ依頼済み（結果待ち）';
export const fuwaDraftOnly = (category, env = process.env) => category === 'jp_reply_draft' && env.ORGIAST_JP_REPLY_DRAFT_LANE !== 'legacy';
export const fuwaPending = () => Object.assign(new Error(FUWA_PENDING_MESSAGE), { code: 'FUWA_PENDING', exitCode: 75 });
export const fuwaBackground = job => /^(?:bg:)?(?:discord-task-digest|mail-task-digest|batch-run|nightly-batch)(?:$|:)/i.test(job);

function readRows(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return text.split(/\r?\n/).flatMap(line => {
    try { return [JSON.parse(line.replace(/^\uFEFF/, ''))]; } catch { return []; }
  });
}

export function enqueueFuwa({ home, dir = process.env.ORGIAST_FUWA_DIR || path.join(home, 'gb-reports', 'fuwa-lane'),
  category, job, prompt, now = Date.now(), deadlineMs = FUWA_DEADLINE_MS }) {
  const requests = path.join(dir, 'requests-000.jsonl');
  const results = path.join(dir, 'results-000.jsonl');
  const key = createHash('sha256').update(JSON.stringify([category, job, prompt])).digest('hex');
  return updateLlmState(path.join(home, '.claude', 'fuwa-requests.json'), state => {
    for (const [hash, entry] of Object.entries(state)) {
      if (Date.parse(entry.deadline) + 24 * 3600000 < now) delete state[hash];
    }
    const existing = state[key];
    if (existing) return { ...existing, results };
    const request = { id: `${key.slice(0, 24)}-${now}`, t: new Date(now).toISOString(), category, job, prompt,
      deadline: new Date(now + deadlineMs).toISOString() };
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(requests, JSON.stringify(request) + '\n', { mode: 0o600 });
    state[key] = { id: request.id, deadline: request.deadline };
    return { ...state[key], results };
  });
}

// A queued draft is retried by its caller, without sleeping or using another lane.
export function checkFuwa(options) {
  const request = enqueueFuwa(options);
  const result = readRows(request.results).find(row => row?.id === request.id && !row.error && row.result != null);
  return result ? (typeof result.result === 'string' ? result.result : JSON.stringify(result.result)) : null;
}

export async function waitForFuwa({ now = Date.now, sleepImpl = sleep, stopAt = Infinity, ...options }) {
  let request;
  try { request = enqueueFuwa({ ...options, now: now() }); }
  catch (error) { console.error(`[fuwa] キューへ登録できません: ${error.message}`); return null; }
  const deadline = Date.parse(request.deadline);
  for (;;) {
    let result;
    try {
      result = readRows(request.results).find(row => row?.id === request.id && !row.error && row.result != null
        && (row.t ? Date.parse(row.t) <= deadline : now() <= deadline));
    } catch (error) { console.error(`[fuwa] 結果を読み取れません: ${error.message}`); return null; }
    if (result) return typeof result.result === 'string' ? result.result : JSON.stringify(result.result);
    const remaining = Math.min(deadline, stopAt) - now();
    if (remaining <= 0) return null;
    await sleepImpl(Math.min(remaining, 15_000));
  }
}
