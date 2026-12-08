import fs from 'node:fs';
import path from 'node:path';

// 同一 category の llm-ask 呼び出しを1時間あたりで制限する（2026-12-08 order-015: DeepSeek 分類が 1h 504 回に達した対策）。
// 超過分は実行せず exit 75 で返し、呼び出し側は「後で再試行」として扱う。0 以下で無効。
export const RATE_CAP_EXIT = 75;
const HOUR = 3_600_000;
const DEFAULT_CAPS = { classification: 150 };

export function capFor(category, env = process.env) {
  const raw = env[`ORGIAST_LLM_CAP_${String(category || '').toUpperCase()}_PER_HOUR`];
  if (raw !== undefined && raw !== '') { const n = Number(raw); return Number.isFinite(n) ? n : 0; }
  return DEFAULT_CAPS[category] || 0;
}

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
