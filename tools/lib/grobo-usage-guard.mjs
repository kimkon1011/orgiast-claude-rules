import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const configURL = new URL('../../config/grobo-usage.json', import.meta.url);
export const usageHome = () => process.env.ORGIAST_HOME || os.homedir();
export const usageDir = home => path.join(home, '.claude', 'grobo-usage');
export const prefixHash = text => crypto.createHash('sha256').update([...String(text)].slice(0, 40).join('')).digest('hex');
export function readJSON(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}
export function readJSONL(file) {
  try { return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
export function writeJSON(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}
export function appendJSONL(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(value) + '\n', 'utf8');
}
export function appendGuardEvent({ home = usageHome(), now = Date.now(), event, ...details }) {
  appendJSONL(path.join(usageDir(home), 'guard-events.jsonl'), { ts: new Date(now).toISOString(), event, ...details });
}
export function holdGroboSend({ chatID, text, sender = 'unknown', ratio, resetAt, replyToMessageID, home = usageHome(), now = Date.now() }) {
  const dir = path.join(usageDir(home), 'held');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dir, 0o700); } catch { /* Windows ACLs are inherited by the current user */ }
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `${stamp}-${prefixHash(text).slice(0, 16)}.json`);
  fs.writeFileSync(file, JSON.stringify({ heldAt: new Date(now).toISOString(), chatID, text, sender, ratio, resetAt, ...(replyToMessageID ? { replyToMessageID } : {}) }) + '\n', { encoding: 'utf8', mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch { /* Windows ACLs are inherited by the current user */ }
  return file;
}
export function loadUsageConfig(file = configURL) {
  const c = readJSON(file);
  if (!c || !Array.isArray(c.chatIDs) || !c.chatIDs.length || c.chatIDs.some(id => typeof id !== 'string' || !id)
    || !Number.isInteger(c.weeklyBudget) || c.weeklyBudget < 1
    || !Number.isInteger(c.reset?.day) || c.reset.day < 0 || c.reset.day > 6
    || !Number.isInteger(c.reset.hour) || c.reset.hour < 0 || c.reset.hour > 23
    || !Number.isInteger(c.reset.minute) || c.reset.minute < 0 || c.reset.minute > 59
    || !Number.isInteger(c.reset.offsetMinutes) || Math.abs(c.reset.offsetMinutes) > 840
    || !Number.isFinite(c.maxSnapshotAgeHours) || c.maxSnapshotAgeHours <= 0) throw new Error('Invalid grobo-usage config');
  return c;
}
export function weekWindow(now, config) {
  const r = config.reset, offset = r.offsetMinutes * 60_000;
  const local = new Date(Number(now) + offset);
  const start = new Date(local);
  start.setUTCHours(r.hour, r.minute, 0, 0);
  start.setUTCDate(start.getUTCDate() - (local.getUTCDay() - r.day + 7) % 7);
  if (start > local) start.setUTCDate(start.getUTCDate() - 7);
  const at = start.getTime() - offset;
  return { start: new Date(at).toISOString(), end: new Date(at + 7 * 86400_000).toISOString() };
}

// A negative phrase is necessary, never sufficient: unknown extra prose is retained.
// Only routine status vocabulary may remain after removing the negative phrases.
export function isNullReport(text) {
  const s = String(text).normalize('NFKC').replace(/\[GROBO-URGENT\]/g, '').replace(/<\/?(?:p|br)\s*\/?>/gi, ' ');
  const negative = /(?:新規|新着|更新|追加|対応|未返信)\s*[:：]?\s*0\s*件|見回り済み|異常なし|変化なし|特になし|問題なし|新着なし|STATUS\s*:\s*NO_CHANGE/gi;
  if (!negative.test(s)) return false;
  if (/https?:\/\/|www\.|[?？]|[1-9]\d*\s*件|期限|締切|依頼|判断|質問|要対応|エラー|失敗|停止|障害|不具合|異常(?:あり|発生)|未完|できない|至急|緊急|お願いします/.test(s)) return false;
  const rest = s.replace(negative, '').replace(/(?:ふわ|Meta Muse|Muse|Claude Code|グロボ|Grok Bot|見回り|巡回|確認|報告|定期|結果|完了|済み|です|でした|しました|ありません|なし|件|本日|今日|全体|すべて|全て|新規|新着|更新|追加|チェック|通知不要|返信不要)/gi, '')
    .replace(/(?:PC\s*)?\d{3}(?:PC)?/g, '').replace(/[\s\p{P}\p{S}0]/gu, '');
  return rest.length === 0;
}
export function budgetDecision({ text, sender, count, config, stale = false }) {
  const urgent = String(text).includes('[GROBO-URGENT]');
  const human = (config.humanRequestSources || []).includes(sender);
  if (stale) return null;
  const ratio = count / config.weeklyBudget;
  if (ratio >= 0.95 && !(urgent && (human || (config.humanRequestSources || []).length === 0))) return 'budget_hold';
  if (ratio >= 0.85 && !urgent) return 'budget_hold';
  return null;
}
export function guardGroboSend({ chatID, text, sender = 'unknown', home = usageHome(), config = loadUsageConfig(), now = Date.now(), budgetCheck = true, inFlight = 0, saveHeld = true, replyToMessageID }) {
  if (!config.chatIDs.includes(chatID)) return null;
  const dir = usageDir(home), ts = new Date(now).toISOString();
  writeJSON(path.join(dir, 'gate-heartbeat.json'), { ts });
  let reason = isNullReport(text) ? 'null_report' : null;
  if (!reason && budgetCheck) {
    const state = readJSON(path.join(dir, 'state.json'));
    const window = weekWindow(now, config);
    const age = now - Date.parse(state?.observedAt);
    const stale = !Number.isInteger(state?.count) || state.count < 0 || !state?.complete || state.week?.start !== window.start || !Number.isFinite(age) || age < 0 || age > config.maxSnapshotAgeHours * 3600_000;
    // Sends after the read snapshot and in-flight requests count immediately.
    const delta = readJSONL(path.join(dir, 'accepted.jsonl')).filter(e => e.ts > (state?.observedAt || window.start) && e.ts >= window.start && e.ts < window.end).length;
    const count = (state?.count || 0) + delta + inFlight;
    if (stale) appendGuardEvent({ home, now, event: 'stale_open', sender, prefixHash: prefixHash(text) });
    reason = budgetDecision({ text, sender, count, config, stale });
    if (!reason && !stale && count / config.weeklyBudget >= 0.95 && String(text).includes('[GROBO-URGENT]')) {
      appendGuardEvent({ home, now, event: 'urgent_open', sender, ratio: count / config.weeklyBudget, prefixHash: prefixHash(text) });
    }
    if (reason === 'budget_hold') {
      const result = { ok: false, suppressed: reason, error: 'grobo_budget_hold', ratio: count / config.weeklyBudget, resetAt: window.end };
      appendJSONL(path.join(dir, 'suppressed.jsonl'), { ts, sender, reason, prefixHash: prefixHash(text) });
      if (saveHeld) holdGroboSend({ chatID, text, sender, ratio: result.ratio, resetAt: result.resetAt, replyToMessageID, home, now });
      return result;
    }
  }
  if (!reason) return null;
  appendJSONL(path.join(dir, 'suppressed.jsonl'), { ts, sender, reason, prefixHash: prefixHash(text) });
  return { ok: true, suppressed: reason };
}
export function recordGroboAccepted({ chatID, text, sender, messageID, home = usageHome(), config = loadUsageConfig(), now = Date.now() }) {
  if (!config.chatIDs.includes(chatID)) return;
  appendJSONL(path.join(usageDir(home), 'accepted.jsonl'), { ts: new Date(now).toISOString(), chatID, sender, messageID: messageID || null, prefixHash: prefixHash(text) });
}
