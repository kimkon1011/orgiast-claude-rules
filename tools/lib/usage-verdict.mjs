// usage-verdict.mjs — PC週間使用率の値があり得るかを判定する。ESM・標準ライブラリのみ・副作用なし。

/**
 * 様々な形式の時刻文字列をパースして ms を返す。
 * - ms 数値
 * - ISO 文字列（'2026-12-22T10:00:00Z' など）
 * - 'YYYY-MM-DD HH:MM:SS JST' / 'YYYY-MM-DD HH:MM JST'
 * - 'YYYY/MM/DD HH:MM:SS JST' / 'YYYY/MM/DD HH:MM JST'
 * - JST 表記なしの 'YYYY-MM-DD HH:MM'（JST とみなす）
 * @param {*} value
 * @returns {number} ms, 読めなければ NaN
 */
function parseTime(value) {
  if (typeof value === 'number') return new Date(value).getTime();
  if (typeof value !== 'string') return NaN;
  const str = value.trim().replace(/\//g, '-').replace(/\s+JST$/i, '+09:00');
  const match = str.match(/^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(Z|[+-]\d\d:?\d\d)?)?$/i);
  if (!match) return NaN;
  const [, date, time = '00:00', zone = '+09:00'] = match;
  // Date.parse が翌月に繰り上げる 2月30日なども除外する。
  const day = Date.parse(date);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return NaN;
  return Date.parse(date + 'T' + time + zone);
}

/**
 * PC の週間使用率があり得る値かを判定する。
 *
 * @param {object} opts
 * @param {number} opts.weekPct - 週間使用率（%）
 * @param {string|number} opts.weekResetAt - リセット時刻
 * @param {string|number} opts.takenAt - 値の取得時刻
 * @param {object|null} [opts.prev] - 前回の値 { weekPct, weekResetAt, takenAt } | null
 * @param {number} [opts.now=Date.now()] - 現在時刻 ms
 * @returns {{ ok: boolean, reasons: string[], codes: string[] }}
 *   codes: 'invalid' | 'time' | 'stale' | 'past_reset' | 'jump' | 'drop'
 */
export function usageVerdict({ weekPct, weekResetAt, takenAt, prev = null, now = Date.now() }) {
  const reasons = [];
  const codes = [];

  function reject(code, reason) {
    codes.push(code);
    reasons.push(reason);
  }

  const takenMs = parseTime(takenAt);
  const resetMs = parseTime(weekResetAt);
  const nowMs = parseTime(now);
  const validPct = Number.isFinite(weekPct) && weekPct >= 0;
  if (!validPct) reject('invalid', '週間使用率の値が異常');
  if (!Number.isFinite(takenMs)) reject('time', '値の取得時刻が読めない');
  if (!Number.isFinite(resetMs)) reject('time', 'リセット時刻が読めない');
  if (!Number.isFinite(nowMs)) reject('time', '現在時刻が読めない');

  const ageMin = (nowMs - takenMs) / 60_000;
  if (ageMin > 60) reject('stale', `${Math.round(ageMin)}分前の値`);
  if (resetMs <= nowMs) reject('past_reset', 'リセット時刻が過ぎている（前の週の値）');

  if (validPct && Number.isFinite(takenMs) && Number.isFinite(resetMs)) {
    const prevTakenMs = parseTime(prev?.takenAt);
    const sameWeek = Number.isFinite(prev?.weekPct) && prev.weekPct >= 0 &&
      Math.abs(parseTime(prev.weekResetAt) - resetMs) < 10 * 60_000 &&
      prevTakenMs < takenMs;
    const baselinePct = sameWeek ? prev.weekPct : 0;
    const baselineMs = sameWeek ? prevTakenMs : resetMs - 7 * 24 * 3_600_000;
    const rise = weekPct - baselinePct;
    const rate = rise / Math.max(0.5, (takenMs - baselineMs) / 3_600_000);
    if (rise >= 20 && rate > 15) {
      reject('jump', `急増（${baselinePct}%→${weekPct}%、1時間あたり${Math.round(rate * 10) / 10}ポイント）`);
    }
    if (sameWeek && rise < -1) reject('drop', `減少（${baselinePct}%→${weekPct}%）`);
  }

  return { ok: codes.length === 0, reasons, codes };
}

/**
 * 判定結果を usage-<PC>.md に書く1行にする。
 *
 * @param {{ ok: boolean, reasons: string[] }} verdict - usageVerdict の返り値
 * @param {{ weekPct: number, takenAt: string|number }} info
 * @returns {string} 1行（改行含まず）
 */
export function usageVerdictLine(verdict, { weekPct, takenAt }) {
  if (verdict.ok) {
    let line = `- 使用量の判定: 確認済み（週間${weekPct}%・実測 ${formatTaken(takenAt)}）`;
    if (weekPct >= 95) {
      line += '。停止しているとは限らない。上限エラーの実記録を確かめてから「停止」と言う';
    }
    return line;
  }
  return `- 使用量の判定: 未確認（${verdict.reasons.join('／')}）。この値を人に伝えない・期限の根拠にしない`;
}

/**
 * takenAt を表示用に整形する。
 * @param {string|number} takenAt
 * @returns {string}
 */
function formatTaken(takenAt) {
  const jst = new Date(parseTime(takenAt) + 9 * 3_600_000);
  return jst.toISOString().slice(0, 16).replace('T', ' ') + ' JST';
}

/**
 * usage-<PC>.md の markdown に判定行を注釈する。
 * 既存の判定行は取り除いてから挿入する。
 *
 * @param {string} markdown - 元の markdown
 * @param {object} opts
 * @param {number} opts.weekPct
 * @param {string|number} opts.weekResetAt
 * @param {string|number} opts.takenAt
 * @param {object|null} [opts.prev]
 * @param {number} [opts.now=Date.now()]
 * @returns {{ markdown: string, verdict: { ok: boolean, reasons: string[], codes: string[] } }}
 */
export function annotateUsageMarkdown(markdown, { weekPct, weekResetAt, takenAt, prev, now }) {
  const verdict = usageVerdict({ weekPct, weekResetAt, takenAt, prev, now });
  const line = usageVerdictLine(verdict, { weekPct, takenAt });
  const newline = markdown.match(/\r?\n/)?.[0] ?? '\n';
  const cleaned = markdown.replace(/^- 使用量の判定:.*(?:\r?\n|$)/gm, '');
  const anchor = /^(?:(?:- )?理由|- extra usage):.*(?:\r?\n|$)/m.exec(cleaned);
  const position = anchor ? anchor.index + anchor[0].length : (/^## /m.exec(cleaned)?.index ?? cleaned.length);
  const before = cleaned.slice(0, position);
  const after = cleaned.slice(position);
  const separator = before && !before.endsWith('\n') ? newline : '';
  const end = after || markdown.endsWith('\n') ? newline : '';
  return { markdown: before + separator + line + end + after, verdict };
}
