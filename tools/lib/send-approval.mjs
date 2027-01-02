// 承認の解釈はここに集約する。ファイル・ネットワークには触れない。
// 既存メール経路の公開APIは維持し、ファイルを読む実装は別モジュールに分離する。
import { createHash } from 'node:crypto';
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

export function salutationHints(body) {
  // 会社・部署の次の行に氏名が来る場合もある。本文中の言及は拾わない。
  const lines = String(body ?? '').trim().split(/\r?\n/, 3);
  const hints = [];
  for (const line of lines) {
    const name = line.trim().replace(/[、,]$/, '');
    if (!name || name.length > 64 || /[。！？!?]/.test(name)) break;
    if (/(?:様|さん|御中)$/.test(name)) {
      hints.push(name);
      if (!name.endsWith('御中')) break;
    } else if (!/株式会社|有限会社|合同会社|法人|(?:部|課|事業所|支店|チーム)$/.test(name)) break;
  }
  return hints;
}

function matchesRecipient(prefix, hints) {
  const raw = prefix.trim().split(/(?:じゃなくて|ではなく|でなく|[、，,。！!？?\n：:])/).at(-1).trim()
    .replace(/^(?:やっぱり|それで|これで|では|じゃあ|宛先は)\s*/, '');
  if (raw.includes('@')) return hints.some(h => String(h).trim().toLowerCase() === raw.toLowerCase());
  const clean = value => normalizeRecipient(value).replace(/御中/g, '');
  const name = clean(raw);
  if (!name || /(?:担当(?:者)?(?:の方|個人)?|前任者|(?:別|他)の(?:人|方)|窓口|個人|本人|アドレス)$/.test(name)) return false;
  return hints.some(h => {
    const display = clean(String(h ?? '').replace(/<[^<>]*@[^<>]*>/g, ''));
    return !display.includes('@') && display.includes(name);
  });
}

export function classifyKimReply(text, { directlyAfterShow = false, recipientHints = [] } = {}) {
  const s = String(text ?? '').trim();
  const answer = (kind, reason) => ({ kind, reason });
  if (/送らな(?!きゃ|ければ|いと|くては|くちゃ)|送らず|送るな(?!ど)|送信しな|待って|止めて|やめ|不要|ダメ|だめ|駄目|\bNG\b|未承認|承認なし|(?:承認|OK)(?:では|じゃ)?ない/i.test(s)) return answer('REJECT', '否定・保留');
  // 人・窓口の指定を、時刻指定や「3社へ送って」等の一括承認と区別する。
  const recipient = /(?:さん|様|御中|くん|担当(?:者)?(?:の方|個人)?|前任者|(?:別|他)の(?:人|方)|窓口|個人|本人|アドレス|[\w.+-]+@[\w.-]+)(?=\s*(?:に|へ)\s*(?:送って|おくって|送信して))/g;
  const addressed = /宛て?(?:で|に|へ)?\s*(?:送って|おくって|送信して)/g;
  const replacement = /(?:じゃなくて|ではなく|でなく).+(?:さん|様|御中|担当者|窓口|アドレス|@[\w.-]+)(?=(?:に|へ|宛て?)[。！!\s]*$)/g;
  if (/宛先(?:を|は)?(?:変え|変更|差し替え)/.test(s)) return answer('EDIT_REQUEST', '宛先の変更指示');
  for (const pattern of [recipient, addressed, replacement]) {
    for (const match of s.matchAll(pattern)) {
      const end = match.index + (pattern === addressed ? 0 : match[0].length);
      if (!matchesRecipient(s.slice(0, end), recipientHints)) return answer('EDIT_REQUEST', '宛先の変更指示');
    }
  }
  if (/直して|修正|変えて|にして|書き換え/.test(s)) return answer('EDIT_REQUEST', '文面の修正依頼');
  // メール既存経路の「送ってと言ったよね？」も明示指示として扱う。
  const reaffirm = /(?:送って|おくって|送信して)(?:と|って)(?:言|い)っ(?:た|ている|てる)(?:のに|よね|でしょ|じゃん|はず|んだけど|んですが|けど|[、。！]|？?$)/.test(s);
  if (/[？?][\s。！!]*$/.test(s) && !reaffirm) return answer('QUESTION', '質問');
  if (/送って|送信して|^(?:これで|それで)?おくって(?:よい|いい|ください)?[。！!\s]*$|(?:これ|それ)で(?:OK|いい|よい|お願い)|承認|.通とも送って/i.test(s) || reaffirm) return answer('APPROVE', '明示の送信承認');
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

const deskHash = text => createHash('sha256').update(text).digest('hex');
const deskLines = text => text.replace(/\r\n?/g, '\n').split('\n').map(line => line.replace(/[ \t　]+$/, ''));
const deskFields = ['ticketId', 'revision', 'text', 'bodyHash', 'approvedAt'];
// 見出しは NFKC にそろえてから読む（全角の英数字・コロン・かっこ・空白を半角として扱う）。
const deskMention = /(?:chat|チャット)[ \t]*id(?:[ \t]*[:=(#][ \t]*|[ \t]+|(?=\d))([a-z0-9_!@.:+-]+)/gi;
const deskDestination = /宛先|宛て先|あて先|送り先|送信先|送付先|経路|(?:^|[^a-z])to[ \t]*:/i;

// 後にあるほど照合が先まで進んだ理由。
const deskReasons = {
  NO_DESK_APPROVAL: '受付に実行中の承認済みカードがありません',
  DESK_HASH_MISMATCH: '受付のカードとハッシュが一致しません。承認された版を確認してください',
  DESK_EXPIRED: '受付の承認日時が不正または期限外です。承認日時を確認してください',
  DESK_BODY_TOO_SHORT: '本文が空です。送る文面を確認してください',
  DESK_BODY_MISMATCH: '受付の承認カードに、この本文がそのままの形では載っていません。承認されたカードの文面を1字も変えずに送ってください',
  DESK_NO_RECIPIENT: '承認カードの、この文面の直前の段落に、送り先のチャット（chatID）を明記してください',
  DESK_RECIPIENT_MISMATCH: '承認カードの、この文面の直前の段落には、別のチャットが書かれています',
  DESK_ALREADY_CONSUMED: 'この承認で、同じ文面を同じ相手へすでに送っています',
};

function deskRecipient(lines, start, ids, title, network) {
  let end = start;
  while (end > 0 && start - end < 2 && !lines[end - 1].trim()) end--;
  let first = end;
  while (first > 0 && end - first < 8 && lines[first - 1].trim()) first--;
  const header = lines.slice(first, end).map(line => line.normalize('NFKC'));
  // 文末の句点などは ID に含めない。
  const found = header.map(line => [...line.matchAll(deskMention)].map(m => m[1].replace(/[.:+-]+$/, '')).filter(Boolean));
  // 宛先・経路を書いた行に chatID があれば、その行だけを送り先として読む（引用元の chatID を送り先と取り違えない）。
  const destination = found.filter((list, i) => list.length && deskDestination.test(header[i]));
  const mentions = (destination.length ? destination : found).flat();
  if (mentions.length) return mentions.some(id => ids.includes(id)) ? 'OK' : 'DESK_RECIPIENT_MISMATCH';
  const text = header.join('\n');
  if (network && text.toLowerCase().includes(network) && [...title].length >= 2 &&
      ['「」', '『』', '“”', '""'].some(([a, b]) => text.includes(a + title + b))) return 'OK';
  return 'DESK_NO_RECIPIENT';
}

export function findDeskApproval({ chatIDs = [], chatTitle, channel, body, approvals, consumed, now = Date.now(), maxAgeHours = 24 }) {
  // 先頭の ID を消費の ID に使う。呼び出し側は、チャットを一意に指す ID を先頭に渡す。
  const ids = [...new Set(chatIDs.filter(id => id != null).map(String))];
  const title = String(chatTitle ?? '').normalize('NFKC').trim();
  const network = normalizeChannel(channel);
  // AI 注記の有無は、承認チャットでの照合と同じく無視する。
  const message = normalizeBody(deskLines(stripAiNote(String(body ?? '')).text).join('\n'));
  const wanted = message.split('\n');
  // 長さでは止めない（短い返事も、カードに行としてそのまま載っていて送り先が合えば承認どおり）。
  const short = !message.trim();
  const used = new Set(Array.from(consumed ?? [], row => typeof row === 'string' ? row : row?.approvalId));
  const priority = Object.keys(deskReasons);
  let code = 'NO_DESK_APPROVAL';
  function record(reason) {
    if (priority.indexOf(reason) > priority.indexOf(code)) code = reason;
  }
  const nowMs = new Date(now).getTime();
  // 形の壊れたカードは読み飛ばす（1件の不備で、ほかのカードの照合を止めない）。
  const cards = (Array.isArray(approvals) ? approvals : [])
    .filter(card => card && deskFields.every(key => typeof card[key] === 'string'))
    .map(card => ({ card, at: Date.parse(card.approvedAt) }))
    .sort((a, b) => (b.at || 0) - (a.at || 0));
  for (const { card: { ticketId, revision, text, bodyHash, approvedAt }, at } of cards) {
    if (deskHash(text) !== bodyHash) { record('DESK_HASH_MISMATCH'); continue; }
    const age = nowMs - at;
    // Date.parse は存在しない月末日を翌月に繰り上げるため、日付部分も確認する。
    const date = approvedAt.slice(0, 10);
    if (!Number.isFinite(age) || !/^\d{4}-\d\d-\d\dT/.test(approvedAt) ||
        new Date(date).toISOString().slice(0, 10) !== date || age < -300000 || age > maxAgeHours * 3600000) {
      record('DESK_EXPIRED');
      continue;
    }
    if (short) { record('DESK_BODY_TOO_SHORT'); continue; }
    const lines = deskLines(text);
    record('DESK_BODY_MISMATCH');
    for (let i = 0; i <= lines.length - wanted.length; i++) {
      if (!wanted.every((line, j) => line === lines[i + j])) continue;
      const recipient = deskRecipient(lines, i, ids, title, network);
      if (recipient !== 'OK') { record(recipient); continue; }
      const approvalId = `desk:${ticketId}:${revision}:${deskHash(message).slice(0, 16)}:${ids[0] ?? ''}`;
      if (used.has(approvalId)) { record('DESK_ALREADY_CONSUMED'); break; }
      return { ok: true, code: 'OK', source: 'desk', approvalId, ticketId,
        reasons: ['受付（Telegram）で承認済みのカードに一致'], replyKinds: [] };
    }
  }
  return { ok: false, code, reasons: [deskReasons[code]], replyKinds: [] };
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
