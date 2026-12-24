// 承認の解釈はここに集約する。ファイル・ネットワークには触れない。
// 既存メール経路の公開APIは維持し、ファイルを読む実装は別モジュールに分離する。
import { stripAiNote } from './ai-note.mjs';
export { normalizeApprovedBody, bodyHash, approvalFile, validApprovalMarker, approvalHashReferences, hasReferencedApproval } from './send-approval-marker.mjs';
export function htmlToText(s) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
  return String(s ?? '').replace(/<br\b[^>]*>|<\/(?:p|li|div)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, key) => entities[key]);
}

export function normalizeBody(s) {
  const lines = String(s ?? '').replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && /^\s*$/.test(lines[0])) lines.shift();
  while (lines.length && /^\s*$/.test(lines.at(-1))) lines.pop();
  return lines.join('\n');
}

export const normalizeRecipient = s => String(s ?? '').replace(/\s|さん|くん|様|ちゃん/g, '');
export function sameRecipient(a, b) {
  a = normalizeRecipient(a); b = normalizeRecipient(b);
  return Boolean(a && b && (a.includes(b) || b.includes(a)));
}
export function normalizeChannel(s) {
  const value = String(s ?? '').trim().toLowerCase();
  return ({ facebook: 'messenger', 'facebook messenger': 'messenger', メール: 'mail', gmail: 'mail', email: 'mail' })[value] || value;
}

export function extractShownBlocks(text) {
  const result = [];
  const pattern = /【送信文面】[ \t]*宛先[:：][ \t]*([^\n]+?)\s*\/\s*経路[:：][ \t]*([^\n]*)\n([\s\S]*?)【ここまで】/g;
  for (const match of String(text ?? '').replace(/\r\n?/g, '\n').matchAll(pattern)) {
    result.push({ recipient: match[1].trim(), channel: match[2].trim(), body: normalizeBody(match[3]) });
  }
  return result;
}

export function classifyKimReply(text, { directlyAfterShow = false } = {}) {
  const s = String(text ?? '').trim();
  const answer = (kind, reason) => ({ kind, reason });
  if (/送らな(?!きゃ|ければ|いと|くては|くちゃ)|送らず|送るな(?!ど)|送信しな|待って|止めて|やめ|不要|ダメ|だめ|駄目|\bNG\b|未承認|承認なし|(?:承認|OK)(?:では|じゃ)?ない/i.test(s)) return answer('REJECT', '否定・保留');
  if (/直して|修正|変えて|にして|書き換え/.test(s)) return answer('EDIT_REQUEST', '文面の修正依頼');
  // メール既存経路の「送ってと言ったよね？」も明示指示として扱う。
  const reaffirm = /(?:送って|おくって|送信して)(?:と|って)(?:言|い)っ(?:た|ている|てる)(?:のに|よね|でしょ|じゃん|はず|んだけど|んですが|けど|[、。！]|？?$)/.test(s);
  if (/[？?][\s。！!]*$/.test(s) && !reaffirm) return answer('QUESTION', '質問');
  if (/送って|送信して|(?:これ|それ)で(?:OK|いい|よい|お願い)|承認|.通とも送って/i.test(s) || reaffirm) return answer('APPROVE', '明示の送信承認');
  if (/^(?:はい|OK|オッケー|いいよ|お願いします)[\s\p{P}\p{Extended_Pictographic}\uFE0F\u200D\p{Emoji_Modifier}]*$/iu.test(s)) {
    return directlyAfterShow ? answer('APPROVE', '全文提示直後の肯定') : answer('OTHER', '全文提示直後ではない肯定');
  }
  const ending = s.replace(/[。！!\s]+$/g, '');
  if (/[＝=]/.test(s) || /.+は.+(?:さん|くん|様)(?:です|のこと)?$|のこと$/.test(ending)) return answer('IDENTITY_ONLY', '本人特定');
  if (/\d{1,4}[年月日時分]|\d{1,2}[:：]\d{2}|[月火水木金土日]曜|[（(][月火水木金土日][）)]|\S+駅/.test(s)) return answer('DATETIME_ONLY', '日時・場所の確認');
  return answer('OTHER', '送信承認ではない返事');
}

export function isExternalChat({ chatID, accountID }, { isInternal }) {
  return !String(accountID ?? '').startsWith('muse.') && !isInternal(chatID);
}

function bodyDifference(shown, sending) {
  const lines = value => normalizeBody(stripAiNote(String(value ?? '')).text).split('\n');
  const a = lines(shown), b = lines(sending);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    const left = [...(a[i] ?? '')], right = [...(b[i] ?? '')];
    let j = 0;
    while (j < Math.min(left.length, right.length) && left[j] === right[j]) j++;
    return `${i + 1}行目・${j + 1}文字目が不一致。提示: ${JSON.stringify(a[i] ?? '')} / 送信: ${JSON.stringify(b[i] ?? '')}`;
  }
}

export function findApproval({ chatID, chatTitle, channel, body, approvalMessages = [], consumed = [], now = Date.now(), maxAgeHours = 24,
  kimSenderIDs = ['@kimkon1011:beeper.com'], fuwaSenderPrefix = '@muse_assistant' }) {
  const end = new Date(now).getTime();
  const messages = approvalMessages.filter(m => m.id && Number.isFinite(Date.parse(m.at)) && Date.parse(m.at) <= end)
    .slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || String(a.id).localeCompare(String(b.id)));
  const fuwa = m => typeof m.senderID === 'string' && m.senderID.startsWith(fuwaSenderPrefix);
  const kim = m => (!m.type || m.type === 'TEXT') && kimSenderIDs.includes(m.senderID);
  const replyKinds = [], reasons = [];
  const record = (m, directlyAfterShow) => {
    const reply = classifyKimReply(m.text, { directlyAfterShow });
    replyKinds.push({ messageID: m.id, at: m.at, ...reply });
    reasons.push(`金さんの返事 ${new Date(m.at).toISOString().slice(11, 16)} は${reply.reason}（${reply.kind}）`);
    return reply.kind;
  };
  const result = (code, extra = {}) => ({ ok: code === 'OK', code, reasons, replyKinds, ...extra });
  const candidates = messages.flatMap((message, index) => fuwa(message) && (!message.type || message.type === 'TEXT')
    ? extractShownBlocks(message.text).filter(block => sameRecipient(chatTitle, block.recipient)).map(block => ({ message, index, block })) : []);
  if (!candidates.length) {
    messages.filter(kim).forEach(m => record(m, false));
    reasons.unshift('この宛先への送信文面の全文提示がありません');
    return result('NO_SHOWN_BODY');
  }
  // 再提示した時点で旧版を失効させる。過去の承認へ戻って送らない。
  const latest = candidates.at(-1);
  const sameShow = candidates.filter(c => c.message === latest.message);
  if (sameShow.length !== 1) {
    reasons.push('同じ宛先の文面が同時に複数提示されています。1文面ずつ承認が必要です');
    return result('NOT_APPROVED');
  }
  const { message: show, index, block } = latest;
  let decision, reply;
  let interveningFuwa = false;
  for (const m of messages.slice(index + 1)) {
    if (m.chatID !== show.chatID || Date.parse(m.at) <= Date.parse(show.at)) continue;
    if (fuwa(m)) interveningFuwa = true;
    if (!kim(m)) continue;
    const kind = record(m, !interveningFuwa);
    if (['APPROVE', 'REJECT', 'EDIT_REQUEST'].includes(kind)) { decision = kind; reply = m; break; }
  }
  if (block.channel && normalizeChannel(block.channel) !== normalizeChannel(channel)) {
    reasons.push(`提示の経路 ${block.channel} と送信先の経路 ${channel || '不明'} が違います`);
    return result('CHANNEL_MISMATCH');
  }
  if (decision === 'REJECT') return result('REJECTED');
  if (decision === 'EDIT_REQUEST') return result('EDIT_REQUESTED');
  if (!decision) {
    const kinds = [...new Set(replyKinds.map(r => r.kind))];
    return result(kinds.length === 1 && ['IDENTITY_ONLY', 'DATETIME_ONLY'].includes(kinds[0]) ? kinds[0] : 'NOT_APPROVED');
  }
  const difference = bodyDifference(block.body, body);
  if (difference) { reasons.push(difference); return result('BODY_MISMATCH'); }
  const approvalId = `${show.id}:${reply.id}:${normalizeRecipient(block.recipient)}`;
  const used = consumed instanceof Set ? consumed : new Set(consumed.map(row => typeof row === 'string' ? row : row.approvalId));
  if (used.has(approvalId)) { reasons.push('この承認は既に送信に使われています'); return result('ALREADY_CONSUMED', { approvalId }); }
  if (end - Date.parse(reply.at) > maxAgeHours * 3600000) { reasons.push('承認の有効期限を過ぎています'); return result('EXPIRED', { approvalId }); }
  return result('OK', { approvalId });
}
