// Core helpers for usage-beat.mjs; no independent scheduler.
import { weekValueTime } from './usage-week-time.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const DRIVE_ID = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';

/** Try known Drive for desktop paths for gb-reports. Returns the first that exists, or null. */
export function findGbReportsDesktopDir(home = process.env.ORGIAST_HOME || os.homedir()) {
  if (process.env.GBREPORTS_DESKTOP_DIR) {
    const env = path.resolve(process.env.GBREPORTS_DESKTOP_DIR);
    if (fs.existsSync(env)) return env;
  }
  const letters = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const candidates = [];
  for (const letter of letters) {
    const drive = `${letter}:\\`;
    candidates.push(path.join(drive, '.shortcut-targets-by-id', DRIVE_ID, 'gb-reports'));
    candidates.push(path.join(drive, 'マイドライブ', 'gb-reports'));
    candidates.push(path.join(drive, 'My Drive', 'gb-reports'));
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

/** Read and parse usage-<PC>.md file. Supports v1 and old 3-line format. */
export function parseUsageMd(filePath) {
  let raw;
  try { raw = fs.readFileSync(filePath, 'utf8'); } catch { return null; }
  const lines = raw.split(/\r?\n/).filter(l => l.trim());
  const result = { weekPct: null, weekPctRaw: null, weekResetAt: null, fiveHourPct: null, fiveHourPctRaw: null, fiveHourResetAt: null, valueTakenAt: null, result: null, failReason: null, retryAfterUntil: null };

  let weekIndex = -1;
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.replace(/^\s*-\s*/, '');
    // v1 format: 週間使用率: 12.3% or 週間使用率: 12.3 % or 7日枠: 12.3%
    const weekMatch = /^(?:週間使用率|週間全体|7日枠)[：:]\s*([\d.]+)\s*%/.exec(line);
    if (weekMatch) {
      weekIndex = line.startsWith('週間使用率') ? index : -1;
      result.weekPctRaw = weekMatch[1];
      result.weekPct = Number(weekMatch[1]);
    }

    // v1/v2: 5時間枠: 12.3%
    const fiveMatch = /^5時間枠[：:]\s*([\d.]+)\s*%(?:（リセット\s*([^）]+)）)?/.exec(line);
    if (fiveMatch) {
      result.fiveHourPctRaw = fiveMatch[1]; result.fiveHourPct = Number(fiveMatch[1]);
      if (fiveMatch[2]) result.fiveHourResetAt = fiveMatch[2].trim();
    }
    const weekFullMatch = /^週間全体[：:]\s*([\d.]+)\s*%(?:（リセット\s*([^）]+)）)?/.exec(line);
    if (weekFullMatch?.[2]) result.weekResetAt = weekFullMatch[2].trim();

    // リセット日時: 2026/12/18 05:00
    const resetMatch = /^(?:リセット日時|5時間枠リセット)[：:]\s*(.+)$/.exec(line);
    if (resetMatch) {
      const val = resetMatch[1].trim();
      // If there's a "7日枠リセット" variant, that's the weekly reset
      if (/^5時間枠リセット/i.test(line)) {
        result.fiveHourResetAt = val;
      } else {
        result.weekResetAt = val;
      }
    }

    // v1: 7日枠リセット
    const weekResetMatch = /^7日枠リセット[：:]\s*(.+)$/.exec(line);
    if (weekResetMatch) result.weekResetAt = weekResetMatch[1].trim();

    // v1: 5時間枠リセット
    const fiveResetMatch = /^5時間枠リセット[：:]\s*(.+)$/.exec(line);
    if (fiveResetMatch) result.fiveHourResetAt = fiveResetMatch[1].trim();

    // 取得時刻: 2026/12/18 21:22
    const takenMatch = /^(?:値の取得時刻|取得時刻)[：:]\s*(.+)$/.exec(line);
    if (takenMatch && (!result.valueTakenAt || line.startsWith('値の取得時刻'))) result.valueTakenAt = takenMatch[1].replace(/（.*$/, '').trim();
    const outcomeMatch = /^取得結果[：:]\s*(.+)$/.exec(line);
    if (outcomeMatch) {
      result.result = outcomeMatch[1].startsWith('成功') ? 'ok' : 'failed';
      if (result.result === 'failed') result.failReason = outcomeMatch[1];
    }
    const retryMatch = /^次に取得できる時刻[：:]\s*(.+)$/.exec(line);
    if (retryMatch) result.retryAfterUntil = retryMatch[1].trim();
  }

  result.valueTakenAt = weekValueTime(lines, weekIndex, result.valueTakenAt) ?? null;
  return result;
}

export function usageFromPlanResult(value, takenAt) {
  if (!value?.available) return null;
  return {
    weekPct: Number(value.sevenDay?.utilization),
    weekResetAt: value.sevenDay?.resetsAt || null,
    fiveHourPct: Number(value.fiveHour?.utilization),
    fiveHourResetAt: value.fiveHour?.resetsAt || null,
    valueTakenAt: new Date(takenAt).toISOString(),
  };
}

export function buildUsageMdContent(value) {
  return [
    value.weekPct != null ? `週間使用率: ${value.weekPct}%` : null,
    value.weekResetAt ? `リセット日時: ${value.weekResetAt}` : null,
    value.fiveHourPct != null ? `5時間枠: ${value.fiveHourPct}%` : null,
    value.fiveHourResetAt ? `5時間枠リセット: ${value.fiveHourResetAt}` : null,
    value.valueTakenAt ? `取得時刻: ${value.valueTakenAt}` : null,
  ].filter(Boolean).join('\n') + '\n';
}

export function isUsageNewer(source, destination) {
  const sourceAt = parseUsageTime(source?.valueTakenAt);
  const destinationAt = parseUsageTime(destination?.valueTakenAt);
  return Number.isFinite(sourceAt) && (!Number.isFinite(destinationAt) || sourceAt > destinationAt);
}

/** Check if text has usage sections (marked by '## ' at start of a line). */
export function hasUsageSections(text) {
  if (!text) return false;
  return /^## /m.test(text);
}

/**
 * Merge a usage value into an existing usage md text, preserving sections after the first '## '.
 * - If existing has no '## ' section (empty, undefined, or minimal header-only), returns buildUsageMdContent(value).
 * - If existing has '## ' sections, only text before the first '## ' is updated and the tail is
 *   preserved byte-for-byte (no split/join, so BOM/CRLF/mixed line endings are untouched).
 * - Lines matching known usage fields (週間使用率, 5時間枠, 取得時刻, リセット日時等) are updated.
 * - Lines like 理由, 取得結果, 次に取得できる時刻 are kept.
 * - 理由 line is set to "理由: なし" if it exists.
 * - 使用量の判定 line is removed entirely (old judgment for stale values).
 * - 5時間枠 line is only added if already present in the header; weekPct and valueTakenAt
 *   are added only when missing.
 * - The result, when re-parsed with parseUsageMd, yields weekPct and valueTakenAt matching `value`.
 */
export function mergeUsageIntoMd(existing, value) {
  if (!existing || !hasUsageSections(existing)) {
    return buildUsageMdContent(value);
  }

  // Find first '## ' at start of a line — this is the section boundary
  const at = existing.search(/^## /m);
  if (at < 0) return buildUsageMdContent(value);

  const head = existing.slice(0, at);
  const tail = existing.slice(at); // preserved byte-for-byte

  // Parse header lines (split only the head)
  const headerLines = head.split(/\r?\n/);
  const newHeaderLines = [];
  const usedFields = new Set();
  const hasExistingFiveHour = headerLines.some(l =>
    /^\s*-\s*5時間枠[：:]/.test(l.replace(/^\s*-\s*/, '')) || /^5時間枠[：:]/.test(l));

  for (const line of headerLines) {
    const trimmed = line.replace(/^\s*-\s*/, '');
    const cleaned = trimmed.replace(/（直近成功値.*$/, '').trim();

    // 使用量の判定 — remove entirely
    if (/^使用量の判定/.test(cleaned)) {
      continue;
    }

    const fieldMatch = /^(週間使用率|週間全体|7日枠)[：:]/.exec(cleaned);
    if (fieldMatch && value.weekPct != null) {
      const prefix = line.startsWith('- ') ? '- ' : '';
      const colon = /[：:]/.exec(cleaned)?.[0] || ':';
      newHeaderLines.push(`${prefix}${fieldMatch[1]}${colon} ${value.weekPct}%`);
      usedFields.add('weekPct');
      continue;
    }
    const weekResetMatch = /^(リセット日時)[：:]/.exec(cleaned);
    if (weekResetMatch && value.weekResetAt) {
      const prefix = line.startsWith('- ') ? '- ' : '';
      const colon = /[：:]/.exec(cleaned)?.[0] || ':';
      newHeaderLines.push(`${prefix}${weekResetMatch[1]}${colon} ${value.weekResetAt}`);
      usedFields.add('weekResetAt');
      continue;
    }
    const fivePctMatch = /^(5時間枠)[：:]/.exec(cleaned);
    if (fivePctMatch && value.fiveHourPct != null) {
      const prefix = line.startsWith('- ') ? '- ' : '';
      const colon = /[：:]/.exec(cleaned)?.[0] || ':';
      const resetPart = value.fiveHourResetAt ? `（リセット ${value.fiveHourResetAt}）` : '';
      newHeaderLines.push(`${prefix}${fivePctMatch[1]}${colon} ${value.fiveHourPct}%${resetPart}`);
      usedFields.add('fiveHourPct');
      continue;
    }
    const fiveResetMatch = /^(5時間枠リセット|7日枠リセット)[：:]/.exec(cleaned);
    if (fiveResetMatch) {
      const key = fiveResetMatch[1];
      const val = key.startsWith('5') ? value.fiveHourResetAt : value.weekResetAt;
      if (val) {
        const prefix = line.startsWith('- ') ? '- ' : '';
        const colon = /[：:]/.exec(cleaned)?.[0] || ':';
        newHeaderLines.push(`${prefix}${key}${colon} ${val}`);
        usedFields.add(key === '5時間枠リセット' ? 'fiveHourResetAt' : 'weekResetAt');
        continue;
      }
      newHeaderLines.push(line);
      continue;
    }
    const takenMatch = /^(値の)?取得時刻[：:]/.exec(cleaned);
    if (takenMatch && value.valueTakenAt) {
      const prefix = line.startsWith('- ') ? '- ' : '';
      const colon = /[：:]/.exec(cleaned)?.[0] || ':';
      newHeaderLines.push(`${prefix}${takenMatch[1] || ''}取得時刻${colon} ${value.valueTakenAt}`);
      usedFields.add('valueTakenAt');
      continue;
    }
    // 理由 line — set to "理由: なし"
    const reasonMatch = /^理由[：:]/.exec(cleaned);
    if (reasonMatch) {
      const prefix = line.startsWith('- ') ? '- ' : '';
      const colon = /[：:]/.exec(cleaned)?.[0] || ':';
      newHeaderLines.push(`${prefix}理由${colon} なし`);
      usedFields.add('reason');
      continue;
    }
    // Preserve other non-usage-value lines
    newHeaderLines.push(line);
  }

  while (newHeaderLines.length && newHeaderLines.at(-1) === '') newHeaderLines.pop();

  // Add weekPct only if missing
  if (value.weekPct != null && !usedFields.has('weekPct')) {
    newHeaderLines.push(`- 週間使用率: ${value.weekPct}%`);
  }
  // Add valueTakenAt only if missing
  if (value.valueTakenAt && !usedFields.has('valueTakenAt')) {
    newHeaderLines.push(`- 取得時刻: ${value.valueTakenAt}`);
  }
  // 5時間枠: only add if already present in the header (not if missing)
  if (value.fiveHourPct != null && !usedFields.has('fiveHourPct') && hasExistingFiveHour) {
    const resetPart = value.fiveHourResetAt ? `（リセット ${value.fiveHourResetAt}）` : '';
    newHeaderLines.push(`- 5時間枠: ${value.fiveHourPct}%${resetPart}`);
  }

  const eol = head.includes('\r\n') ? '\r\n' : '\n';
  const blank = /\r?\n\r?\n$/.test(head) ? eol : '';
  return newHeaderLines.join(eol) + eol + blank + tail;
}

// 2026-12-22 指示 20261222-1939: DriveFS 障害や強制終了で一時ファイルが残るため直接更新する。
export function writeInPlace(file, content, { fsImpl = fs } = {}) {
  const data = Buffer.from(content);
  let fd;
  try {
    fd = fsImpl.openSync(file, 'r+');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    fd = fsImpl.openSync(file, 'wx');
  }
  try {
    let offset = 0;
    while (offset < data.length) {
      const written = fsImpl.writeSync(fd, data, offset, data.length - offset, offset);
      if (written === 0) throw new Error('writeSync returned 0 bytes');
      offset += written;
    }
    // 書き込み失敗で既存ファイルを空にしないよう、最後に余った末尾だけを切る。
    fsImpl.ftruncateSync(fd, data.length);
  } finally {
    fsImpl.closeSync(fd);
  }
}

// ローカル専用。Drive マウント上のファイルには writeInPlace を使う。
export function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
}

/** Read usage beat state file. */
export function readUsageBeatState(home = process.env.ORGIAST_HOME || os.homedir()) {
  try {
    return JSON.parse(fs.readFileSync(path.join(home, '.claude', 'usage-beat-state.json'), 'utf8'));
  } catch {
    return { lastFetchAt: null, retryAfterUntil: null };
  }
}

/** Write usage beat state file. */
export function writeUsageBeatState(state, home = process.env.ORGIAST_HOME || os.homedir()) {
  const file = path.join(home, '.claude', 'usage-beat-state.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state) + '\n', { mode: 0o600 });
}

/** Find the age of a value in minutes, using valueTakenAt string. Returns Infinity if unknown. */
export function valueAgeMinutes(valueTakenAt, now = Date.now()) {
  if (!valueTakenAt) return Infinity;
  const parsed = parseUsageTime(valueTakenAt);
  if (!Number.isFinite(parsed)) return Infinity;
  return (now - parsed) / 60000;
}

export function parseUsageTime(value) {
  const text = String(value || '').trim();
  const jst = /^(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?\s*JST$/i.exec(text);
  if (jst) return Date.UTC(Number(jst[1]), Number(jst[2]) - 1, Number(jst[3]), Number(jst[4]) - 9, Number(jst[5]), Number(jst[6] || 0));
  return Date.parse(text);
}

export function ensureUsageBeatInstalled({
  home = process.env.ORGIAST_HOME || os.homedir(),
  toolsDir = path.resolve(import.meta.dirname, '..'),
  platform = process.platform,
  now = Date.now(),
  run = execFileSync,
  intervalMs = 86_400_000,
} = {}) {
  if (platform !== 'win32') return { status: 'skip', reason: 'non-windows' };
  const stateFile = path.join(home, '.claude', 'usage-beat-self-install.json');
  let state = {};
  try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  const last = Date.parse(state.lastEnsureAt || '');
  if (Number.isFinite(last) && now - last < intervalMs) return { status: 'skip', reason: 'within-24h' };
  const script = path.join(toolsDir, 'register-usage-beat.ps1');
  try {
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Ensure'], {
      encoding: 'utf8', timeout: 60_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ORGIAST_HOME: home },
    });
    atomicWrite(stateFile, JSON.stringify({ lastEnsureAt: new Date(now).toISOString() }) + '\n');
    return { status: 'ok' };
  } catch (error) {
    return { status: 'error', reason: String(error?.message || error).split(/\r?\n/)[0].slice(0, 200) };
  }
}

/** Read latest order poll run time from file. */
export function readOrderPollLastRun(home, pc) {
  const dir = path.join(home, 'gb-reports');
  for (const name of [`latest-order-poll-${pc}.md`, `latest-orderpoll-${pc}.md`]) {
    try {
      const stat = fs.statSync(path.join(dir, name));
      return new Date(stat.mtimeMs).toISOString();
    } catch {}
  }
  return null;
}
