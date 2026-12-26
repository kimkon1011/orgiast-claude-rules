import fs from 'node:fs';
import path from 'node:path';

// 同一 category の llm-ask 呼び出しを1時間あたりで制限する（2026-12-08 order-015: DeepSeek 分類が 1h 504 回に達した対策）。
// 超過分は実行せず exit 75 で返し、呼び出し側は「後で再試行」として扱う。0 以下で無効。
export const RATE_CAP_EXIT = 75;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DEFAULT_CAPS = { classification: 150 };
// 2026-12-18 order-015 指示 classification-batching-cap: classification は目安800件/日。
export const DEFAULT_DAILY_CAPS = { classification: 800 };

export function capFor(category, env = process.env) {
  const raw = env[`ORGIAST_LLM_CAP_${String(category || '').toUpperCase()}_PER_HOUR`];
  if (raw !== undefined && raw !== '') { const n = Number(raw); return Number.isFinite(n) ? n : 0; }
  return DEFAULT_CAPS[category] || 0;
}

export function dailyCapFor(category, env = process.env) {
  const raw = env[`ORGIAST_LLM_CAP_${String(category || '').toUpperCase()}_PER_DAY`];
  if (raw !== undefined && raw !== '') { const n = Number(raw); return Number.isFinite(n) ? n : 0; }
  return DEFAULT_DAILY_CAPS[category] || 0;
}

// 1実行（予約ジョブの1回の起動）あたりの上限。根本対策が効くまでの安全弁（2026-12-11 指示 014-cheap-ai-root-cause）。
// 実測 12/4〜12/11（作業用014）: fleet-mail 中央値6・最大8、stalled-session-hourly 中央値6・最大48、nightly-batch 中央値27・最大153（夜間の実作業）。
// 実行の識別子は ORGIAST_JOB_RUN（nightly-bootstrap.ps1 が付ける）。無ければ ORGIAST_JOB＋親プロセス。どちらも無い対話セッションは対象外。
const DEFAULT_RUN_CAP = 20;
const JOB_RUN_CAPS = { 'nightly-batch': 200 };
const RUN_TTL = 6 * HOUR;

export function runCapFor(job, env = process.env) {
  const raw = env.ORGIAST_LLM_RUN_CAP;
  if (raw !== undefined && raw !== '') { const n = Number(raw); return Number.isFinite(n) ? n : 0; }
  const base = String(job || '').split(':')[0];
  return JOB_RUN_CAPS[base] ?? DEFAULT_RUN_CAP;
}

export function runKeyFrom(env = process.env, ppid = process.ppid) {
  if (env.ORGIAST_JOB_RUN) return String(env.ORGIAST_JOB_RUN);
  if (env.ORGIAST_JOB) return `${env.ORGIAST_JOB}:ppid:${ppid}`;
  return '';
}

// state は { [runKey]: { n, t } }。6時間より古い実行は捨てる。
export function takeRunSlot({ run, job, file, now = Date.now(), env = process.env }) {
  const cap = runCapFor(job, env);
  if (!run || cap <= 0) return { ok: true, cap, used: 0 };
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  for (const [k, v] of Object.entries(state)) if (!v || !Number.isFinite(v.t) || now - v.t > RUN_TTL) delete state[k];
  const used = state[run]?.n || 0;
  if (used >= cap) {
    const first = !state[run].capped; // 上限到達の記録は1実行につき1回だけ
    if (first) { state[run].capped = true; writeState(file, state); }
    return { ok: false, cap, used, first };
  }
  state[run] = { n: used + 1, t: now };
  writeState(file, state);
  return { ok: true, cap, used: used + 1 };
}
function writeState(file, state) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(state)); } catch {} }

// 許可なら ok:true を返し、その1回を state に記録する。state は { [category]: [epochMs...] } の小さな JSON。
export function takeSlot({ category, file, now = Date.now(), env = process.env }) {
  const cap = capFor(category, env);
  if (!category || cap <= 0) return { ok: true, cap, used: 0 };
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  const recent = (Array.isArray(state[category]) ? state[category] : []).filter(t => Number.isFinite(t) && now - t < HOUR);
  if (recent.length >= cap) return { ok: false, cap, used: recent.length };
  recent.push(now);
  state[category] = recent;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(state)); } catch {}
  return { ok: true, cap, used: recent.length };
}

// 許可なら ok:true を返し、その1回を直近24時間の state に記録する。指示実行は止めずに記録だけ行う。
export function takeDailySlot({ category, file, now = Date.now(), env = process.env, exempt = false }) {
  const cap = dailyCapFor(category, env);
  if (!category || cap <= 0) return { ok: true, cap, used: 0 };
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  const recent = (Array.isArray(state[category]) ? state[category] : []).filter(t => Number.isFinite(t) && now - t < DAY);
  if (!exempt && recent.length >= cap) return { ok: false, cap, used: recent.length };
  recent.push(now);
  state[category] = recent;
  writeState(file, state);
  return { ok: true, cap, used: recent.length };
}
