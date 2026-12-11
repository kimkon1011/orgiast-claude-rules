/**
 * 共通ペースゲート — claude-pace-hold.json を読み、過速時の Claude 起動を抑制する。
 *
 * claude-pace.mjs が書き込む `~/.claude/claude-pace-hold.json` を参照し、
 * hold 中は無人ジョブの起動をスキップする。緊急 (urgent) のジョブは常に通す。
 *
 * readPaceHold と shouldSkipForPace の2関数を提供。
 * 各 Claude 起動点の直前に shouldSkipForPace を呼び、skip なら起動しない。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * hold ファイルのパスを返す。
 * @param {string} home
 * @returns {string}
 */
export function paceHoldPath(home = os.homedir()) {
  return path.join(home, '.claude', 'claude-pace-hold.json');
}

/**
 * JSONL スキップ記録のパスを返す。
 * @param {string} home
 * @returns {string}
 */
export function paceGateSkipsPath(home = os.homedir()) {
  return path.join(home, '.claude', 'pace-gate-skips.jsonl');
}

/**
 * claude-pace-hold.json を読み、現在有効な hold の状態を返す。
 *
 * @param {{ home?: string, now?: number }} options
 * @returns {{ hold: boolean, until?: string, status?: string, reason: string }}
 *
 * 返り値:
 *   hold=false, reason='no-hold-file'   — ファイルが無い・読めない（fail-open）
 *   hold=true,  reason, until, status   — hold が有効
 *   hold=false, reason='expired'        — hold は書かれているが期限切れ
 *   hold=false, reason='not-held'       — hold=false と書かれている
 */
export function readPaceHold({ home = os.homedir(), now = Date.now() } = {}) {
  try {
    const raw = fs.readFileSync(paceHoldPath(home), 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return { hold: false, reason: 'no-hold-file' };
    if (data.hold !== true) return { hold: false, reason: 'not-held' };
    const until = String(data.until || '');
    const untilMs = Date.parse(until);
    if (!Number.isFinite(untilMs)) return { hold: false, reason: 'invalid-until' };
    if (untilMs <= now) return { hold: false, reason: 'expired', until };
    return { hold: true, until, status: String(data.status || ''), reason: String(data.reason || data.status || 'pace-hold') };
  } catch (error) {
    if (error.code === 'ENOENT') return { hold: false, reason: 'no-hold-file' };
    // JSON parse error なども fail-open
    return { hold: false, reason: 'no-hold-file' };
  }
}

/**
 * ペースhold が有効な場合にスキップすべきかを判定する。
 * 判定結果を `~/.claude/pace-gate-skips.jsonl` に追記する（append 失敗は握りつぶす）。
 *
 * @param {{ home?: string, now?: number, job: string, urgent?: boolean, detail?: string }} options
 * @returns {{ skip: boolean, why: string, until?: string, status?: string }}
 *
 * urgent === true なら必ず skip=false を返す（緊急・判断用の予備は常に通す）。
 * hold 中かつ非 urgent なら skip=true + JSONL 追記。
 * hold 無効なら skip=false。
 */
export function shouldSkipForPace({ home = os.homedir(), now = Date.now(), job = '', urgent = false, detail = '' } = {}) {
  if (urgent) return { skip: false, why: 'urgent-bypass' };

  const hold = readPaceHold({ home, now });
  if (!hold.hold) return { skip: false, why: hold.reason };

  // hold 中 → JSONL に記録してスキップ
  const skipRecord = {
    ts: new Date(now).toISOString(),
    job,
    detail: detail || '',
    until: hold.until || '',
    status: hold.status || '',
  };
  try {
    const p = paceGateSkipsPath(home);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.appendFileSync(p, `${JSON.stringify(skipRecord)}\n`);
  } catch { /* append 失敗は握りつぶす。ログ消失で起動を止めない */ }

  return { skip: true, why: 'pace-hold', until: hold.until, status: hold.status };
}
