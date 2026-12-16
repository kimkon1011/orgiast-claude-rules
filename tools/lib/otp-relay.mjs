const CODE_WORD = /(?:verification\s*code|one[ -]?time|passcode|code|コード|ワンタイム|パスワード|認証|確認|OTP|セキュリティ)/i;
const ASK_CODE_WORD = /(?:verification\s*code|one[ -]?time|passcode|code|コード|ワンタイムパスワード|認証(?:番号|コード)|確認(?:番号|コード)|OTP|パスコード)/i;
const ASK_WORD = /(?:送って|教えて|お願い|ください|読んで|入力して|お知らせ)/i;
const REPORT_WORD = /(?:受け取り|受け取った|渡しました|入力しました|入力画面へ渡しました)/i;
const SELF_READ = /(?:ブラウザ(?:自身|が自分で)|自分で\s*Gmailを開いて|金さんは何もしないで|操作は不要)/i;

const textOnly = value => String(value ?? '')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/gi, ' ');

export function isOtpAsk(text) {
  const clean = textOnly(text);
  if (REPORT_WORD.test(clean) || SELF_READ.test(clean)) return false;
  if (/IDとパスワードを入れて/i.test(clean)) return false;
  if (!ASK_CODE_WORD.test(clean) || !ASK_WORD.test(clean)) return false;
  const units = clean.split(/[。！？!?\r\n]+/).filter(Boolean);
  if (units.some(unit => ASK_CODE_WORD.test(unit) && ASK_WORD.test(unit))) return true;
  const codes = [...clean.matchAll(new RegExp(ASK_CODE_WORD.source, 'gi'))];
  const asks = [...clean.matchAll(new RegExp(ASK_WORD.source, 'gi'))];
  return codes.some(code => asks.some(ask => Math.abs(code.index - ask.index) <= 80));
}

export function askHints(text, senders) {
  const clean = textOnly(text);
  return (senders || []).filter(sender => (sender.hints || []).some(hint => clean.toLocaleLowerCase().includes(String(hint).toLocaleLowerCase())))
    .map(sender => sender.id);
}

const asciiDigits = value => String(value ?? '').replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xFF10));

function senderFor(mail, senders) {
  const haystack = `${mail.from || ''} ${mail.subject || ''}`.toLowerCase();
  return (senders || []).find(sender => (sender.match || []).some(match => haystack.includes(String(match).toLowerCase())));
}

function candidatesIn(text) {
  const normalized = asciiDigits(text);
  const found = [];
  for (const match of normalized.matchAll(/(?<!\d)(\d{4,8})(?!\d)/g)) {
    const code = match[1], start = match.index, end = start + code.length;
    const before = normalized.slice(Math.max(0, start - 60), start);
    const after = normalized.slice(end, end + 60);
    const context = `${before}${code}${after}`;
    if (!CODE_WORD.test(context)) continue;
    if (/\d{1,4}[\/-]$/.test(before) || /^[\/-]\d{1,4}/.test(after)) continue;
    if (/\d{1,2}:$/.test(before) || /^:\d{2}/.test(after) || code === '2026') continue;
    if (/[\d,]$/.test(before) && /^[\d,]*(?:円|¥)/.test(after)) continue;
    if (/(?:円|¥)\s*$/.test(before) || /^\s*(?:円|¥)/.test(after)) continue;
    if (/(?:末尾|下\s*4桁)[^\d]{0,12}$/.test(before)) continue;
    const phoneWindow = normalized.slice(Math.max(0, start - 8), end + 8);
    if (/0\d{1,4}-\d{1,4}-\d{3,4}/.test(phoneWindow) || /(?<!\d)0\d{9,10}(?!\d)/.test(phoneWindow)) continue;
    found.push(code);
  }
  return [...new Set(found)];
}

export function extractOtp(mail, senders, options = {}) {
  const sender = senderFor(mail, senders);
  if (!sender && options.allowUnknownSenders === false) return null;
  const subjectCandidates = candidatesIn(mail.subject || '');
  const bodyCandidates = candidatesIn(mail.body || mail.snippet || '');
  const candidates = subjectCandidates.length ? subjectCandidates : bodyCandidates;
  if (candidates.length !== 1) return null;
  const received = new Date(Number(mail.internalDate) || mail.internalDate);
  if (!Number.isFinite(received.getTime())) return null;
  return { code: candidates[0], senderId: sender?.id || 'unknown', receivedAt: received.toISOString() };
}

export function pickOtp(mails, { askAt, now, hints = [], lookbackMinutes = 20 }) {
  const lower = new Date(askAt).getTime() - lookbackMinutes * 60_000;
  const upper = new Date(now).getTime();
  let matches = (mails || []).filter(mail => {
    const at = new Date(mail.receivedAt).getTime();
    return Number.isFinite(at) && at >= lower && at <= upper;
  });
  if (hints.length) {
    const preferred = matches.filter(mail => hints.includes(mail.senderId));
    if (preferred.length) matches = preferred;
  }
  return matches.sort((a, b) => new Date(b.receivedAt) - new Date(a.receivedAt))[0] || null;
}

export function buildReply({ code, senderLabel, receivedAt }) {
  const time = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(receivedAt));
  return `【自動応答（機械）・金さんは対応不要です】${senderLabel} から ${time} に届いたコードは ${code} です。このまま入力画面へ渡してください。`;
}

export function maskCode(code) { return code ? `${String(code)[0]}${'*'.repeat(Math.max(0, String(code).length - 1))}` : null; }

export function alreadyAnswered(messagesAfterAsk, kimSenderIDs) {
  const ids = new Set(kimSenderIDs || []);
  return (messagesAfterAsk || []).some(message => ids.has(message.senderID) && (/(?:^|\D)\d{4,8}(?:\D|$)/.test(asciiDigits(message.text || '')) || (!String(message.text || '').trim() && Boolean(message.attachment || message.attachments?.length))));
}

export function activeScopedApproval(approvals, scope, now = new Date()) {
  const current = new Date(now).getTime();
  return (approvals || []).find(approval => approval?.scope === scope && !approval.revokedAt &&
    Number.isFinite(Date.parse(approval.approvedAt)) && String(approval.approver || '').trim() && String(approval.source || '').trim() &&
    (!approval.expiresAt || (Number.isFinite(Date.parse(approval.expiresAt)) && Date.parse(approval.expiresAt) > current))) || null;
}
