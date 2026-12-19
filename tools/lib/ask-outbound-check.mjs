/**
 * 直近の送信記録と突き合わせて、既に案内済みの可能性があるかを確認する。
 * 純粋関数（ネットワーク・ファイル操作なし）。
 */

const ASCII_EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;

/**
 * 文字列からメールアドレスを重複なく取り出す。
 * 全角＠も ASCII @ に正規化して拾い、小文字化して返す。
 */
export function extractAddresses(text) {
  if (!text) return [];
  const normalized = String(text).replace(/＠/g, '@');
  const matches = normalized.match(ASCII_EMAIL_RE);
  if (!matches) return [];
  return [...new Set(matches.map(a => a.toLowerCase()))];
}

/**
 * JST の ISO 8601 文字列を生成する（例: 2026-12-03T12:00:00+09:00）。
 * followup-ledger.mjs の toIsoJst と同じ形式。
 */
export function toIsoJst(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type) => parts.find(p => p.type === type)?.value ?? '00';
  const offset = '+09:00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}${offset}`;
}

/**
 * sentMessages から addresses のいずれかに宛てた直近 windowHours 以内の送信記録を探す。
 *
 * @param {object} params
 * @param {string[]} params.addresses - 小文字化済みのメールアドレス配列
 * @param {Array<{id: string, to: string, subject: string, sentAt: string}>} params.sentMessages
 * @param {Date} [params.now] - 基準時刻
 * @param {number} [params.windowHours=72] - 対象時間窓（時間）
 * @returns {{ matched: boolean, hits: Array<{id: string, to: string, subject: string, sentAt: string}> }}
 */
export function findRecentOutbound({ addresses, sentMessages, now = new Date(), windowHours = 72 }) {
  if (!addresses?.length || !sentMessages?.length) return { matched: false, hits: [] };

  const cutoff = new Date(now.getTime() - windowHours * 60 * 60 * 1000);
  const lowerAddresses = addresses.map(a => a.toLowerCase());

  const hits = sentMessages.filter(msg => {
    if (!msg.to || !msg.sentAt) return false;
    const sentDate = new Date(msg.sentAt);
    if (isNaN(sentDate.getTime())) return false;
    if (sentDate < cutoff) return false;
    const toLower = msg.to.toLowerCase();
    return lowerAddresses.some(addr => toLower.includes(addr));
  });

  return { matched: hits.length > 0, hits };
}

/**
 * ブロックメッセージを構築する。
 * 各 hit の id / to / sentAt と、スキップ用フラグを含む。
 */
export function buildBlockMessage(hits) {
  const lines = hits.map(h =>
    `  - id: ${h.id} → ${h.to} (${h.subject || '(件名なし)'}) [${h.sentAt}]`
  );
  return [
    `直近72時間以内に以下の送信記録があります。既に案内済みの可能性があります。`,
    ...lines,
    ``,
    `既に不要だと確かめたうえで記録するなら --ack-outbound-checked を付けて再実行してください。`,
  ].join('\n');
}