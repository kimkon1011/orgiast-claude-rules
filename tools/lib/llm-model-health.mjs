import fs from 'node:fs';
import path from 'node:path';
import { readLlmState, updateLlmState } from './llm-state.mjs';

const HOUR = 3600000;
const defaults = {
  'openrouter/baidu/ernie-5.5-flash-preview:free': { status: 'suspended', reason: 'http_404' },
  'gemini/gemini-3.6-flash': { status: 'suspended', reason: 'http_402' },
};
const keyFor = ({ provider, model }) => `${provider}/${model}`;
// lane-health.json stores provider summary. Model states live independently
// so a successful probe of one OpenRouter model cannot restore another.
const healthFile = dir => path.join(dir, 'lane-suspend.json');
const cacheFile = dir => path.join(dir, 'lane-probe-cache.json');
const fastFailure = /^(?:http_)?(?:401|402|403|404)$/;
const failure = /^(?:http_(?:401|402|403|404|5\d\d)|timeout|network|unusable)$/;

function read(file) {
  try { return readLlmState(file); }
  catch (error) { console.error(`[lane-state] ${error.message}`); return {}; }
}

export function modelLaneState(dir, candidate) {
  const key = keyFor(candidate);
  return read(healthFile(dir))[key] ?? defaults[key] ?? {};
}

export function modelLaneBlock(dir, candidate, now = Date.now()) {
  const state = modelLaneState(dir, candidate);
  const providerState = candidate.provider === 'groq' ? read(path.join(dir, 'lane-health.json')).lanes?.groq : null;
  if (providerState?.reason === 'quota_wait' && (Number(providerState.until) || Date.parse(providerState.until)) > now
    && (!providerState.model || providerState.model === candidate.model)) return 'quota_wait';
  if (state.status === 'suspended') return 'suspended';
  if (state.status === 'quota_wait' && state.until > now) return 'quota_wait';
  return '';
}

export function claimModelProbe(dir, candidate, now = Date.now()) {
  const key = keyFor(candidate);
  return updateLlmState(healthFile(dir), state => {
    const entry = state[key] ?? defaults[key] ?? {};
    if (entry.status === 'quota_wait' && entry.until > now) return false;
    if (entry.status !== 'suspended') return true;
    if (entry.probedAt != null && now - entry.probedAt < HOUR) return false;
    state[key] = { ...entry, probedAt: now };
    return true;
  });
}

export function groqRetryAt(reason, now) {
  const match = String(reason).match(/try again in\s+((?:\d+(?:\.\d+)?\s*(?:ms|[dhms])\s*)+)/i);
  if (!match) return 0;
  const unit = { d: 86400000, h: HOUR, m: 60000, s: 1000, ms: 1 };
  return now + [...match[1].matchAll(/(\d+(?:\.\d+)?)\s*(ms|[dhms])/gi)]
    .reduce((total, [, number, name]) => total + Number(number) * unit[name.toLowerCase()], 0);
}

function retryAt(reason, now, defaultHours) {
  // z.ai のタイムゾーン省略時は中国標準時。
  const reset = String(reason).match(/reset(?:s)? at (\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(Z|[+-]\d{2}:\d{2})?/i);
  const until = reset ? Date.parse(`${reset[1]}T${reset[2]}${reset[3] || '+08:00'}`) : groqRetryAt(reason, now);
  if (!Number.isFinite(until) || (!reset && !until)) return now + defaultHours * HOUR;
  return until > now ? until : now + HOUR;
}

export function noteModelOutcome(dir, candidate, {
  status, reason, probe = false, now = Date.now(), category = '', stopAfter = 5, defaultHours = 6,
}) {
  const key = keyFor(candidate);
  const tpdUntil = candidate.provider === 'groq' && status === 'http_429' && /TPD|tokens per day/i.test(reason)
    ? groqRetryAt(reason, now) : 0;
  if (status === 'ok' && !Object.keys(modelLaneState(dir, candidate)).length) return;
  const stopped = updateLlmState(healthFile(dir), state => {
    const previous = state[key] ?? defaults[key] ?? {};
    const waiting = previous.status === 'quota_wait' && previous.until > now;
    if (status === 'ok') {
      state[key] = waiting || (previous.status === 'suspended' && !probe)
        ? { ...previous, streak: 0 } : { status: 'active', streak: 0 };
      return;
    }
    const expired = previous.status === 'quota_wait' && !waiting;
    // 自PCの通信障害は従来の failures に計上し、連続失敗の判定からは除く。
    const countsForAutoStop = status !== 'network';
    const streak = (expired ? 0 : previous.streak || 0) + (countsForAutoStop ? 1 : 0);
    if (previous.status === 'suspended' || waiting) {
      state[key] = { ...previous, streak };
      return;
    }
    const next = expired ? { status: 'active', streak, failures: previous.failures, hardFailures: previous.hardFailures } : { ...previous, streak };
    if (failure.test(status)) {
      const failures = (previous.failures || 0) + 1;
      const hardFailures = fastFailure.test(status) ? (previous.hardFailures || 0) + 1 : 0;
      Object.assign(next, { failures, hardFailures, reason: status,
        status: failures >= 10 || hardFailures >= 5 ? 'suspended' : 'active' });
    }
    state[key] = next;
    if (next.status === 'suspended') return;
    if (countsForAutoStop && streak >= stopAfter) {
      const until = retryAt(reason, now, defaultHours);
      const lastReason = String(reason || status).slice(0, 200);
      Object.assign(next, { status: 'quota_wait', until, reason: 'auto_stop_consecutive_failures', lastReason });
      return { t: new Date(now).toISOString(), key, category, streak, lastStatus: status, lastReason, until };
    }
    if (tpdUntil > now) state[key] = { status: 'quota_wait', until: tpdUntil, reason: 'http_429', streak };
  });
  if (stopped) {
    console.error(`[auto-stop] ${key} を連続${stopped.streak}回失敗のため ${new Date(stopped.until).toISOString()} まで停止`);
    fs.appendFileSync(path.join(dir, 'lane-auto-stop.jsonl'), JSON.stringify(stopped) + '\n', { mode: 0o600 });
  }
}

export function cachedProbe(dir, candidate, now = Date.now()) {
  if (modelLaneBlock(dir, candidate, now)) return null;
  const cached = read(cacheFile(dir))[keyFor(candidate)];
  return cached && now >= cached.t && now - cached.t < 30 * 60_000 ? cached : null;
}

export function rememberProbe(dir, candidate, result, now = Date.now()) {
  updateLlmState(cacheFile(dir), state => {
    for (const [key, entry] of Object.entries(state)) if (now - entry.t >= 30 * 60_000) delete state[key];
    state[keyFor(candidate)] = { t: now, result };
  });
}
