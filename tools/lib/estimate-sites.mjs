import fs from 'node:fs';
import { createHash } from 'node:crypto';

export const estimateConfig = JSON.parse(fs.readFileSync(new URL('../../config/estimate-site-senders.json', import.meta.url), 'utf8'));
export function estimateSender(from, config = estimateConfig) {
  const domain = String(from || '').match(/@([a-z0-9.-]+)/i)?.[1]?.toLowerCase();
  return config.senders.find(s => domain === s.domain || domain?.endsWith(`.${s.domain}`)) || null;
}
// Sender-only retrieval: categories, unread state, aliases and group recipients never exclude candidates.
export function estimateSendersQuery(config = estimateConfig) {
  return `{${config.senders.map(s => `from:${s.domain}`).join(' ')}}`;
}
export function estimateQuery(config = estimateConfig) {
  return `newer_than:${config.lookbackDays}d ${estimateSendersQuery(config)}`;
}
export function withEstimateSites(query, config = estimateConfig) {
  return `{(${query}) (${estimateQuery(config)})}`;
}
export function classifyEstimate(message, config = estimateConfig) {
  const site = estimateSender(message?.from, config);
  if (!site || (message.labels || message.labelIds || []).some(l => ['SENT', 'DRAFT', 'TRASH', 'SPAM'].includes(l))) return null;
  const subject = String(message.subject || '');
  const body = String(message.body || message.snippet || '');
  const text = `${subject}\n${body}`;
  const messageNotice = /(?:様からの|新着|新しい|未読の)?メッセージ(?:が|を|の|は|到着)|メッセージ[\s\S]{0,30}(?:届|受信|確認)|未開封のメッセージ/.test(text);
  const progress = /ご紹介案件の進捗報告|案件.{0,20}進捗.{0,15}(?:報告|確認)|交渉ID.{0,30}進捗|案件の確定報告|確定報告が未完了/.test(text);
  const request = /新着案件|未回答案件|見積(?:もり|り)?依頼|再見積|お問い合わせNo[.．]?|新しい工事の情報をお届け|(?:相談|依頼|案件).{0,120}(?:届きました|届いています|紹介されました)|案件No.{0,20}当選/.test(text);
  // Marketing subject wins unless the mail carries an actual customer message/progress request.
  const marketing = /newsletter@/i.test(message.from || '') || /セミナー|キャンペーン|メルマガ|メールマガジン|お役立ち|活用術|集客ノウハウ|今週の新着|再開特典|【PR】|【広告】/.test(subject);
  if (/運営からのお知らせ|個人情報漏えい|利用規約.{0,10}改定/.test(subject) && !/メッセージ.{0,20}(?:届|受信)|ご紹介案件/.test(subject)) return null;
  if (marketing && !messageNotice && !progress || !messageNotice && !progress && !request) return null;
  const caseNo = text.match(/(?:お問い合わせ|案件)\s*(?:No[.．]?|番号|ID)\s*[:：#]?\s*(\d+)/i)?.[1] || '';
  const company = text.match(/送信者[：:]\s*([^\n]+?)(?:様|（|\()/)?.[1]?.trim()
    || subject.match(/】(.+?)様からのメッセージ/)?.[1]?.trim() || '';
  const portalUrl = text.match(/https:\/\/[^\s<>]+\/mypage\/[^\s<>]+/)?.[0] || '';
  const receivedAt = Number(message.internalDate) || Date.parse(message.date || '') || 0;
  const key = caseNo || message.threadId || message.id;
  if (!key) return null;
  return { id: `estimate:${createHash('sha256').update(`${site.domain}|${key}`).digest('hex').slice(0, 20)}`,
    site: site.name, domain: site.domain, kind: progress ? 'progress' : messageNotice ? 'message' : 'lead',
    caseNo, company, portalUrl, receivedAt, messageId: message.id, threadId: message.threadId,
    subject, body, unread: (message.labels || message.labelIds || []).includes('UNREAD'), status: '対応記録未確認' };
}
// JST weekdays 09:00–18:00. Company holidays can be supplied by the caller.
export function businessElapsed(start, end, { holidays = [], ...hours } = estimateConfig.businessHours) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  const offset = 9 * 3600_000, dayMs = 86400_000;
  let total = 0;
  for (let day = Math.floor((start + offset) / dayMs) * dayMs; day < end + offset; day += dayMs) {
    const d = new Date(day), weekday = d.getUTCDay();
    if (!weekday || weekday === 6 || holidays.includes(d.toISOString().slice(0, 10))) continue;
    total += Math.max(0, Math.min(end, day - offset + hours.end * 3600_000) - Math.max(start, day - offset + hours.start * 3600_000));
  }
  return total;
}
export function handledEstimate(item, records = []) {
  return records.some(r => r.id === item.id && ['replied', 'handled', 'closed'].includes(r.status)
    && typeof r.evidence === 'string' && r.evidence.trim() && Date.parse(r.at) >= item.receivedAt);
}
