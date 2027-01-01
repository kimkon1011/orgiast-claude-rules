// State transitions and decisions. All I/O is supplied by the caller.
import { bodyHash, normalizeApprovedBody, normalizeBody, htmlToText, classifyKimReply, salutationHints, extractShownBlocks, sameRecipient, normalizeRecipient, normalizeChannel } from './send-approval.mjs';
import { hasAiSignature, matchesAiSend, readAiSendLogs } from './ai-send-evidence.mjs';
import { singlePeopleMailbox } from './internal-people.mjs';

const ORDER_FIELDS = { 送信台帳ID: 'id', 承認チャット: 'chatID', 全文提示: 'shownMessageID', 金さんの承認: 'approvalMessageID',
  経路: 'channel', 宛先: 'to', CC: 'cc', 件名: 'subject', 差出人: 'from', スレッド: 'threadId' };
export function parseOrder(text) {
  const fields = {};
  const pattern = new RegExp(`(?:^|\\n|[ \\t]+/[ \\t]+)[ \\t]*(${Object.keys(ORDER_FIELDS).join('|')})[ \\t]*[:：][ \\t]*`, 'g');
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const matches = [...source.matchAll(pattern)];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i], key = ORDER_FIELDS[match[1]];
    const value = source.slice(match.index + match[0].length, matches[i + 1]?.index).split(/\r?\n/, 1)[0].trim();
    if (fields[key] !== undefined && fields[key] !== value) return { ok: false, reason: `行が重複して食い違っています: ${match[1]}` };
    fields[key] = value;
  }
  if (fields.id) return { ok: true, id: fields.id };
  const required = ['承認チャット', '全文提示', '金さんの承認', '経路', '宛先'];
  const missing = required.filter(label => !fields[ORDER_FIELDS[label]]);
  if (missing.length) return { ok: false, reason: `必須行が不足しています: ${missing.join('・')}` };
  const channel = normalizeChannel(fields.channel);
  return { ok: true, input: { channel, to: channel === 'mail' ? addresses(fields.to) : fields.to,
    toName: channel === 'mail' && !addresses(fields.to).length ? fields.to : undefined,
    cc: addresses(fields.cc), subject: fields.subject, from: fields.from, threadId: fields.threadId,
    approval: { chatID: fields.chatID, shownMessageID: fields.shownMessageID, approvalMessageID: fields.approvalMessageID } } };
}

export const PENDING = new Set(['approved', 'executing', 'sent_unverified', 'blocked', 'needs_full_text']);
export const emptyLedger = () => ({ version: 1, items: {}, cursors: {}, pendingCandidates: [], llmUsageByDay: {}, inboxProcessed: [], errors: [] });
export const messageAt = m => m?.at || m?.timestamp || m?.ts || m?.createdAt;
export const messageText = m => /<\/?(?:p|div|br|strong|blockquote|ul|li)\b/i.test(m?.text || '') ? htmlToText(m.text) : String(m?.text || '');
export function displayedChatText(message) {
  const text = String(message?.text || '').replace(/<ol\b([^>]*)>([\s\S]*?)<\/ol>/gi, (_all, attrs, body) => {
    let number = Number(attrs.match(/\bstart=["']?(\d+)/i)?.[1] || 1);
    return body.replace(/<li\b[^>]*>/gi, () => `${number++}. `);
  });
  return messageText({ text });
}
export const itemsOf = ledger => Object.values(ledger?.items || {});
const iso = now => new Date(now).toISOString();
const ms = value => new Date(value).getTime();
const minute = 60000;
export const hashBody = text => bodyHash(normalizeApprovedBody(text));
export const addresses = value => [...new Set((Array.isArray(value) ? value : [value || '']).flatMap(v => String(v).toLowerCase().match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []))].sort();
export const sameAddresses = (a, b) => JSON.stringify(addresses(a)) === JSON.stringify(addresses(b));
export const isAi = (m, cfg) => String(m?.senderID || '').startsWith(cfg.fuwaSenderPrefix || '@muse_assistant') || (cfg.aiSenderIDs || []).includes(m?.senderID);
export const isKim = (m, cfg) => (cfg.kimSenderIDs || []).includes(m?.senderID) && !m?.isDeleted && (!m?.type || m.type === 'TEXT');
export function contentMatch(expected, actualBody) {
  const lines = [...new Set(normalizeBody(expected).split('\n').filter((line, i) => !(i === 0 && /^件名[:：]/.test(line)) && [...line].length >= 12))];
  const actual = normalizeBody(actualBody), count = lines.filter(line => actual.includes(line)).length;
  return lines.length > 0 && count >= 2 && count / lines.length >= 0.8;
}
export function extractExcerpts(shown, kimQuote) {
  return [...new Set(normalizeBody(shown).split('\n').map(line => line.trim().replace(/^[「『“>]+|[」』”]+$/g, ''))
    .filter(line => [...line].length >= 20 && !normalizeBody(kimQuote).includes(line)))];
}
export function excerptMatch(excerpts, body) {
  const actual = normalizeBody(body), matches = [...new Set(excerpts || [])].filter(line => actual.includes(line));
  return matches.length >= 2 || matches.some(line => [...line].length >= 40);
}
export function normalizeSubject(subject) {
  const value = String(subject || '').trim();
  return /^(?:[（(]?\s*)?(?:不明|未確認|未記載|記載なし|件名なし|件名不明|なし|unknown|n\/?a|null)(?:$|[\s（(:：)）])/i.test(value) ? '' : value;
}
export function displaySubject(entry) {
  return normalizeSubject(entry.subject) || (entry.isThreadReply ? '（既存スレッドへの返信）' : '（件名未確認）');
}
export function chatSearchExcerpts(entry) {
  const source = entry.approval.kind === 'full' && entry.bodyText
    ? extractExcerpts(entry.bodyText, '') : entry.excerpts || [];
  return [...new Set(source.map(s => normalizeBody(s)).filter(s => [...s].length >= 20 && !/^件名[:：]/.test(s)))].slice(0, 2);
}
export function matchChat(toName, chats) {
  const wanted = normalizeRecipient(toName).toLowerCase();
  if (!wanted) return null;
  const title = chat => normalizeRecipient(chat.title || chat.name || chat.chat || '').toLowerCase();
  const exact = chats.filter(c => title(c) === wanted);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const tokens = String(toName).split(/[\s・、,\/×]+/).map(t => normalizeRecipient(t).toLowerCase().replace(/グループ$/, '')).filter(t => t.length >= 2 && !/^(line|messenger)$/.test(t));
  const matches = chats.filter(c => title(c) && (title(c).includes(wanted) || wanted.includes(title(c)) || tokens.some(t => title(c).includes(t))));
  return matches.length === 1 ? matches[0] : null;
}
const recipientStopWords = [
  '特定非営利活動法人', '一般社団法人', '一般財団法人', '公益社団法人', '公益財団法人', '社会福祉法人',
  '代表取締役', '合同会社', '株式会社', '有限会社', '合資会社', '合名会社', '医療法人', '学校法人', 'NPO法人',
  '取締役', 'ご担当者', '担当者', 'グループ', '御中', '社長', '部長', '課長', '代表', '様', 'さん',
];
export function recipientNameTokens(value) {
  let normalized = normalizeRecipient(value);
  for (const word of recipientStopWords) normalized = normalized.replaceAll(word, '|');
  return [...new Set(normalized.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーA-Za-z0-9]+/gu) || [])]
    .map(token => token.toLowerCase()).filter(token => [...token].length >= 2);
}
const tokenMatches = (left, right) => left === right || left.includes(right) || right.includes(left);
export function isInternalRecipient(input, cfg) {
  const internal = cfg.internalRecipients || {};
  const names = [
    ...(internal.lineDisplayNames || []), ...(internal.names || []), ...(cfg.staffAddresses?.names || []),
    ...(cfg.staffAddresses?.addresses || []).filter(value => value && typeof value === 'object').flatMap(value => [value.name, value.displayName]),
  ].filter(Boolean).flatMap(recipientNameTokens);
  const recipientTokens = recipientNameTokens(input.toName || input.targetName || '');
  if (recipientTokens.length && recipientTokens.every(token => names.some(name => tokenMatches(token, name)))) return true;
  const recipientAddresses = addresses([input.to, input.cc]);
  const known = new Set([...(internal.emailAddresses || []), ...(cfg.staffAddresses?.addresses || [])]
    .map(value => typeof value === 'string' ? value : value?.address || value?.email).filter(Boolean).map(value => value.toLowerCase()));
  const domains = new Set((internal.emailDomains || []).map(value => String(value).toLowerCase().replace(/^@/, '')));
  const configured = address => known.has(address) || domains.has(address.split('@').at(-1));
  if (recipientAddresses.length && recipientAddresses.every(configured)) return true;
  if (!cfg.internalPeopleEmails?.size || (input.channel && normalizeChannel(input.channel) !== 'mail')) return false;
  // For the additional trust path, require every mailbox, including copies, to match.
  const recipients = [input.to, input.cc, input.bcc].flat().flatMap(value =>
    String(value ?? '').normalize('NFKC').split(/[,;]/u)).filter(value => value.trim()).map(singlePeopleMailbox);
  return recipients.some(address => cfg.internalPeopleEmails.has(address))
    && recipients.every(address => address && (configured(address) || cfg.internalPeopleEmails.has(address)));
}
export function supersedeRelated(state, entry, now) {
  if (!['approved', 'sent_verified'].includes(entry.status)) return;
  for (const old of itemsOf(state)) {
    const oldAt = ms(old.approval.approvalAt || old.createdAt), laterAt = ms(entry.approval.approvalAt || entry.createdAt);
    if (old.id === entry.id || old.approval.chatID !== entry.approval.chatID
      || !Number.isFinite(oldAt) || !Number.isFinite(laterAt) || laterAt <= oldAt || laterAt - oldAt > 24 * 3600000) continue;
    // Preserve the pre-existing, explicit replacement path for an unsent approved
    // draft. The broader recipient-word rule below applies only to needs_full_text.
    const explicitReplacement = old.status === 'approved' && !old.sendAttemptAt && !old.sent?.messageId
      && /差し替え文面|訂正文/.test(entry.approval.kimQuote || '') && old.channel === entry.channel
      && entry.presentedToName && normalizeRecipient(entry.presentedToName) === normalizeRecipient(old.presentedToName);
    const oldTokens = recipientNameTokens(old.toName), laterTokens = recipientNameTokens(entry.toName);
    if (explicitReplacement || old.status === 'needs_full_text' && oldTokens.some(token => laterTokens.includes(token))) {
      state.items[old.id] = transition(old, 'superseded', '同じ送信', now, { evidence: entry.id });
    }
  }
}
export function reconcileSuperseded(state, now) {
  for (const entry of itemsOf(state)) supersedeRelated(state, entry, now);
}
export function jst(now) {
  const d = new Date(ms(now) + 9 * 3600000);
  return { date: d.toISOString().slice(0, 10).replaceAll('-', ''), time: d.toISOString().slice(11, 16), day: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` };
}
export function transition(entry, status, reason, now, extra = {}) {
  return { ...entry, ...extra, status, statusReason: reason, updatedAt: iso(now),
    history: [...(entry.history || []), { at: iso(now), from: entry.status, to: status, reason }] };
}
export async function readChat(chatID, { listMessages, maxPages = 10, limit = 100, stopAt, notBefore } = {}) {
  const all = new Map(), cursors = new Set();
  const notBeforeMs = ms(notBefore);
  let cursor, stopReason = '';
  for (let i = 0; i < maxPages; i++) {
    const page = await listMessages(chatID, { limit, ...(cursor ? { cursor, direction: 'before' } : {}) });
    const rows = page.items || [];
    for (const m of rows) if (m.id && (!m.chatID || m.chatID === chatID)) all.set(String(m.id), { ...m, id: String(m.id), chatID });
    if (stopAt && all.has(String(stopAt))) { stopReason = 'stopAt'; break; }
    const oldestOnPage = rows.map(m => ms(messageAt(m))).filter(Number.isFinite).sort((a, b) => a - b)[0];
    if (Number.isFinite(notBeforeMs) && Number.isFinite(oldestOnPage) && oldestOnPage < notBeforeMs) { stopReason = 'notBefore'; break; }
    const next = page.oldestCursor || page.nextCursor;
    if (!page.hasMore || !next || cursors.has(next) || !rows.length) { stopReason = 'exhausted'; break; }
    if (i === maxPages - 1) { stopReason = 'safetyLimit'; break; }
    cursors.add(next); cursor = next;
  }
  const result = [...all.values()].sort((a, b) => ms(messageAt(a)) - ms(messageAt(b)));
  const oldest = result.filter(m => Number.isFinite(ms(messageAt(m)))).sort((a, b) => ms(messageAt(a)) - ms(messageAt(b)))[0];
  Object.defineProperty(result, 'scan', { value: { stopReason, count: result.length, oldestAt: oldest ? messageAt(oldest) : '' } });
  return result;
}
export async function getMessageById(chatID, messageID, deps) {
  return (await readChat(chatID, { ...deps, stopAt: messageID })).find(m => m.id === String(messageID)) || null;
}
function shownTexts(text) {
  const plain = messageText({ text });
  if (!/<ol\b/i.test(text)) return [plain];
  // Adjacent HTML paragraphs and lists may be copied with a blank line between them.
  const spaced = text.replace(/<\/p>(?=<ol\b)|<\/ol>(?=<p\b)/gi, '$&\n');
  return [...new Set([displayedChatText({ text: spaced }), displayedChatText({ text }), plain, messageText({ text: spaced })])];
}
export function extractBodyFromShown(text, input) {
  for (const plain of shownTexts(text)) {
    const body = extractPlainBody(plain, input);
    if (body !== null) return body;
  }
  return null;
}
function matchingBlock(blocks, { to, toName, channel } = {}) {
  const matching = blocks.filter(b => (!channel || normalizeChannel(b.channel) === normalizeChannel(channel))
    && (!to && !toName || sameRecipient(b.recipient, toName || (Array.isArray(to) ? to.join(',') : to)) || sameAddresses(b.recipient, to) && addresses(to).length));
  return matching.length === 1 ? matching[0] : null;
}
function extractPlainBody(plain, input) {
  const blocks = extractShownBlocks(plain);
  if (blocks.length) return matchingBlock(blocks, input)?.body ?? null;
  const framed = [...plain.matchAll(/(?:^|\n)(?:——+|---+)\s*\n([\s\S]*?)\n(?:——+|---+)(?=\s*(?:\n|$))/g)];
  if (framed.length === 1) return normalizeBody(framed[0][1]);
  const simple = [...plain.matchAll(/【送信文面】\s*\n([\s\S]*?)【ここまで】/g)];
  return simple.length === 1 ? normalizeBody(simple[0][1]) : null;
}
function isGreeting(line) {
  return /^(?:株式会社|有限会社)/.test(line)
    || line.length < 65 && /(?:様|さん|御中)[\s、,]*$/.test(line)
    || /^(?:Dear|To)\b.{0,80},$/.test(line);
}

function isUnframedLetter(text, body) {
  // Require whole lines so a partial signature cannot pass as the end of a letter.
  const shown = '\n' + normalizeBody(text) + '\n';
  const start = shown.indexOf('\n' + body + '\n');
  if (start < 0) return false;
  const prefix = shown.slice(0, start).split('\n').map(line => line.trim()).filter(Boolean);
  if (prefix.length > 3 || prefix.some(line => [...line].length > 200)) return false;
  const subject = /^(?:件名|Subject)[:：]/;
  if (subject.test(prefix.at(-1))) prefix.pop();
  // Short headings may precede the subject, but not another letter or prose.
  if (prefix.length > 2 || prefix.some(line => subject.test(line) || isGreeting(line) || /[。.!?！？]$/.test(line))) return false;
  const rest = shown.slice(start + 1 + body.length).trimStart();
  return !rest || /^(?:日本語訳|訳|Translation|【|---)/.test(rest);
}

function recipientCount(text) {
  const value = text.normalize('NFKC').match(/(\d+|[一二三四五六七八九十]+)\s*(?:社|通|件|名|人|か所|箇所)/)?.[1];
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number.isSafeInteger(Number(value)) ? Number(value) : 1;
  const digit = c => '〇一二三四五六七八九'.indexOf(c);
  const parts = value.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/);
  if (parts) return (parts[1] ? digit(parts[1]) : 1) * 10 + (parts[2] ? digit(parts[2]) : 0);
  return value.length === 1 ? digit(value) : 1;
}

export function recipientKey({ to, toName, channel }) {
  const mail = addresses(to);
  return mail.length ? mail.join(',') : normalizeChannel(channel || 'beeper') + ':' + normalizeRecipient(String(to || '') || toName || '宛先未確認');
}

function approvalRecipients(input) {
  return [input.toName, input.presentedToName, ...addresses(input.to), ...salutationHints(input.bodyText)].filter(Boolean);
}
function changedAfterApproval(messages, approvalAt, cfg, now, recipientHints) {
  return messages.some(m => isKim(m, cfg) && ms(messageAt(m)) > ms(approvalAt) && ms(messageAt(m)) <= ms(now)
    && ['REJECT', 'EDIT_REQUEST'].includes(classifyKimReply(messageText(m), { recipientHints }).kind));
}
export async function recheckApproval(entry, cfg, deps, now) {
  const { chatID, approvalAt, approvalMessageID, kimQuote } = entry.approval;
  const rows = await readChat(chatID, { listMessages: deps.listMessages, maxPages: 3, limit: cfg.scan.pageSize, notBefore: approvalAt });
  if (changedAfterApproval(rows, approvalAt, cfg, deps.clock?.() || now, approvalRecipients(entry))) return 'CHANGED_AFTER_APPROVAL';
  // 承認まで遡れない、または承認自体が変更・削除された場合も送らない。
  const reply = rows.find(m => m.id === String(approvalMessageID));
  if (!reply || !isKim(reply, cfg) || messageText(reply) !== kimQuote || ms(messageAt(reply)) !== ms(approvalAt)) return 'APPROVAL_UNVERIFIED';
  return null;
}
export async function verifyApproval(input, cfg, deps, now) {
  const a = input.approval || input;
  const approval = { chatID: a.chatID, chatTitle: a.chatTitle || a.chatID, approvalMessageID: a.approvalMessageID,
    shownMessageID: a.shownMessageID || '', verifiedBy: input.by || 'send-ledger', kind: 'instruction_only' };
  const fail = (reason, kind = 'instruction_only') => ({ ok: false, status: 'needs_full_text', reason, approval: { ...approval, kind, verifiedAt: null } });
  const notBefore = new Date(ms(now) - (cfg.approvalMaxAgeHours + 2) * 3600000).toISOString();
  let messages;
  try { messages = await readChat(a.chatID, { listMessages: deps.listMessages, maxPages: cfg.scan.maxPagesForApproval ?? 200,
    limit: cfg.scan.pageSize, stopAt: a.shownMessageID || a.approvalMessageID, notBefore }); }
  catch { return fail('金さん本人の承認メッセージを確認できません（Beeper読取失敗）'); }
  const reply = messages.find(m => m.id === String(a.approvalMessageID));
  const shown = messages.find(m => m.id === String(a.shownMessageID));
  if ((!reply || !shown) && messages.scan?.stopReason === 'safetyLimit') {
    return fail(`承認メッセージを有効期間内まで読み切れませんでした（読んだ件数 ${messages.scan.count}・最古 ${messages.scan.oldestAt || '不明'}）`);
  }
  if (!reply || !isKim(reply, cfg)) return fail('金さん本人の承認メッセージを確認できません');
  let logs;
  try { logs = await (deps.readAiSendLogs || readAiSendLogs)(cfg.aiSendLogs); } catch { /* 読めないログは理由に残す。 */ }
  const logReason = !logs || logs.missing ? 'AI送信記録なし' : '';
  approval.aiSendLogReason = logReason;
  if (hasAiSignature(messageText(reply)) || matchesAiSend(reply, logs?.rows)) return fail('金さん本人の承認メッセージを確認できません');
  Object.assign(approval, { approvalAt: messageAt(reply), kimQuote: messageText(reply) });
  if (!['mail', 'line', 'messenger', 'beeper'].includes(normalizeChannel(input.channel))) return fail('送信経路を確認できません');
  if (!shown || shown.isDeleted || !isAi(shown, cfg) || shown.type && shown.type !== 'TEXT') return fail('AIによる全文提示がありません');
  approval.shownAt = messageAt(shown);
  const delta = ms(messageAt(reply)) - ms(messageAt(shown));
  if (!Number.isFinite(delta) || delta <= 0 || delta > cfg.approvalMaxAgeHours * 3600000 || ms(messageAt(reply)) > ms(now)) return fail('提示と承認の時系列・有効期間が不正です');
  const between = messages.filter(m => !m.isDeleted && ms(messageAt(m)) > ms(messageAt(shown)) && ms(messageAt(m)) < ms(messageAt(reply)));
  const confirmation = between.findLast(m => isAi(m, cfg)
    && /(?:送って|送信|送り|送る).*(?:よいですか|良いですか|いいですか|大丈夫ですか|ますか|ましょうか|[?？])/.test(messageText(m)));
  approval.recipientLimit = recipientCount(approval.kimQuote) ?? recipientCount(messageText(confirmation)) ?? 1;
  const recipientHints = approvalRecipients(input);
  const classification = classifyKimReply(messageText(reply), { directlyAfterShow: between.length === 0, recipientHints });
  // The shared classifier does not classify every colloquial edit/send spelling.
  const edit = /外して|除いて|削って|削除して|訂正|追記|追加して/.test(messageText(reply));
  if (edit || classification.kind === 'EDIT_REQUEST') return fail('修正後の全文の再提示が必要です', 'edit');
  const colloquial = /^(?:それで|これで)?おくって(?:よい|いい)?[。！!\s]*$|この文(?:面|案)で.+へ送信する[。！!\s]*$/.test(messageText(reply));
  if (classification.kind !== 'APPROVE' && !colloquial) return fail(classification.reason);
  const body = normalizeBody(input.bodyText);
  const candidates = shownTexts(shown.text).filter(text => body && normalizeBody(text).includes(body));
  if (!candidates.length) return fail('提示本文と送信本文が一字一致しません', 'summary_only');
  // Keep the full-body and recipient checks on the same rendering as the match.
  const blocks = candidates.map(extractShownBlocks);
  if (blocks.some(list => list.length)) {
    const block = blocks.map(list => matchingBlock(list, input)).find(b => b?.body === body);
    if (!block) return fail('宛先・経路または提示全文と一致しません', 'summary_only');
    if (addresses(block?.recipient).length && !sameAddresses(block.recipient, input.to)) return fail('提示のメール宛先と一致しません');
  } else {
    const withoutSubject = text => normalizeBody(text.replace(/^件名[:：][^\n]*\n/, ''));
    const framed = candidates.map(text => extractPlainBody(text, input)).filter(Boolean);
    // A subject is metadata; the outgoing body may omit only that first line.
    if (framed.length) {
      if (!framed.some(text => body === text || body === withoutSubject(text))) return fail('提示全文と一致しません', 'summary_only');
    } else {
      if (!isGreeting(body.split('\n')[0]) || !candidates.some(text =>
        body === withoutSubject(text) || isUnframedLetter(text, body)))
        return fail('全文としての区切り・宛名を確認できません', 'summary_only');
    }
  }
  // Later revocations/replacements cannot be bypassed by supplying an old ID.
  const later = messages.filter(m => ms(messageAt(m)) > ms(messageAt(reply)) && ms(messageAt(m)) <= ms(now));
  if (changedAfterApproval(later, approval.approvalAt, cfg, now, recipientHints)) return { ...fail('承認後に取消・修正指示があります', 'edit'), blockCode: 'CHANGED_AFTER_APPROVAL' };
  if (later.some(m => isAi(m, cfg) && extractShownBlocks(messageText(m)).some(b => sameRecipient(b.recipient, input.toName || String(input.to))))) return fail('後の全文提示があります。最新版の承認が必要です', 'edit');
  return { ok: true, status: 'approved', reason: ['Beeperの全文提示と金さんの承認を照合済み', logReason].filter(Boolean).join('／'), lastKimAt: messageAt(messages.filter(m => isKim(m, cfg) && ms(messageAt(m)) <= ms(now)).at(-1)),
    addressPending: normalizeChannel(input.channel) === 'mail' && !addresses(input.to).length,
    approval: { ...approval, verifiedAt: iso(now), kind: 'full' } };
}
export function createEntry(input, verified, cfg, now) {
  const id = `sl-${jst(verified.approval.approvalAt || now).date}-${bodyHash(`${verified.approval.chatID}:${verified.approval.approvalMessageID}:${recipientKey(input)}`).slice(0, 8)}`;
  return { id, channel: normalizeChannel(input.channel || 'beeper'), to: input.to || '', cc: input.cc || [], toName: input.toName || String(input.to || '宛先未確認'),
    from: input.from || cfg.mailboxes[0], subject: normalizeSubject(input.subject), threadId: input.threadId || '', draftId: input.draftId || '',
    ...(input.presentedToName ? { presentedToName: input.presentedToName } : {}),
    bodyText: input.bodyText || '', bodyHash: hashBody(input.bodyText), caseName: input.caseName || '', targetName: input.targetName || '', approval: verified.approval,
    addressPending: normalizeChannel(input.channel) === 'mail' && !addresses(input.to).length,
    addressEvidence: addresses(input.to).length && verified.ok ? { method: 'shown', messageId: verified.approval.shownMessageID } : null,
    excerpts: [], delegatedSender: cfg.mailboxes[0],
    source: input.source || 'cli', ...(input.sendInstruction ? { sendInstruction: input.sendInstruction } : {}), status: verified.status, statusReason: verified.reason, blockCode: '', executor: 'fuwa',
    escalations: [], kimNotices: [], sent: null, history: [{ at: iso(now), to: verified.status, reason: verified.reason }], createdAt: iso(now), updatedAt: iso(now) };
}
export function findLedgerApproval({ ledger, entryId }) {
  const e = ledger?.items?.[entryId];
  return e?.status === 'approved' && e.approval?.verifiedAt && e.approval.kind === 'full' && !e.sendAttemptAt && !e.sent?.messageId ? e : null;
}
export function findLedgerApprovalByBody({ ledger, to, bodyHash: hash, cc, from, subject }) {
  return itemsOf(ledger).find(e => findLedgerApproval({ ledger, entryId: e.id }) && e.bodyHash === hash
    && e.channel === 'mail' && addresses(to).length && sameAddresses(e.to, to)
    && (cc === undefined || sameAddresses(e.cc, cc)) && (from === undefined || sameAddresses(e.from, from))
    && (subject === undefined || e.subject === subject)) || null;
}
export const mailAt = m => m.internalDate ? Number(m.internalDate) : ms(m.at || m.date);
export function isSentMail(message, user) {
  if (message.draftId || message.labels?.includes('DRAFT')) return false;
  return message.labels?.includes('SENT') || (!message.labels && !message.draftId)
    || user === 'seisaku-team@orgiast.jp' && addresses(message.from).some(a => a.endsWith('@orgiast.jp'));
}
export function applyResolvedAddress(entry, fields, now) {
  const resolved = { ...entry, ...fields, subject: normalizeSubject(fields.subject ?? entry.subject), addressPending: false, addressResolvedAt: iso(now), handoffCode: '', handoffReason: '' };
  return entry.status === 'blocked' && entry.blockCode === 'ADDRESS_UNRESOLVED' && entry.approval.kind === 'full' && !entry.sendAttemptAt
    ? transition(resolved, 'approved', '宛先の根拠を確認。実行時に承認と未送信を再照合します', now, { blockCode: '' }) : resolved;
}
export async function resolveAddress(entry, cfg, deps, now) {
  if (entry.channel !== 'mail' || !entry.addressPending || !entry.bodyText) return entry;
  const after = ms(entry.approval.approvalAt) - 48 * 3600000;
  const matches = [], errors = [];
  for (const user of cfg.mailboxes) {
    try {
      let pageToken;
      for (let page = 0; page < cfg.scan.maxPages; page++) {
        const result = await deps.searchGmail({ user, query: `(in:drafts OR in:sent OR from:orgiast.jp) after:${Math.floor(after / 1000)}`,
          max: cfg.readbackMax, withBody: true, bodyLimit: 50000, pageToken });
        for (const m of result.messages || []) {
          if (m.id && mailAt(m) >= after && mailAt(m) <= ms(now) && addresses(m.to).length
            && (m.labels?.includes('DRAFT') || isSentMail(m, user)) && contentMatch(entry.bodyText, m.body)) matches.push({ ...m, mailbox: user });
        }
        pageToken = result.nextPageToken;
        if (!pageToken) break;
        if (page === cfg.scan.maxPages - 1) errors.push(`${user}: 宛先探索ページ上限`);
      }
    } catch (error) { errors.push(`${user}: ${error.message}`); }
  }
  const sets = new Set(matches.map(m => JSON.stringify([addresses(m.to), addresses(m.cc)])));
  // Never select between contradictory recipient sets by timestamp alone.
  if (sets.size !== 1) return { ...entry, addressResolutionError: sets.size > 1 ? '本文に一致する宛先が複数あります' : errors.join('; ') || null };
  const m = matches.sort((a, b) => mailAt(b) - mailAt(a))[0];
  return applyResolvedAddress(entry, { to: addresses(m.to), cc: addresses(m.cc), threadId: m.threadId || '', subject: m.subject || entry.subject,
    addressResolutionError: null,
    addressEvidence: { method: 'content-80', messageId: m.id, ...(m.draftId ? { draftId: m.draftId } : {}), mailbox: m.mailbox, at: iso(now) } }, now);
}
export async function readback(entry, cfg, deps, now) {
  if (!PENDING.has(entry.status) || !entry.approval.approvalAt) return entry;
  const approvalAt = ms(entry.approval.approvalAt), after = approvalAt - 5 * minute;
  let match, mailbox, method, errors = [];
  const matches = (body, at) => {
    if (entry.approval.kind === 'full' && entry.bodyText && contentMatch(entry.bodyText, body)) return 'content-80';
    if ((entry.status === 'needs_full_text' || entry.approval.kind !== 'full' || !entry.bodyText)
      && at >= approvalAt && at <= approvalAt + 48 * 3600000 && excerptMatch(entry.excerpts, body)) return 'excerpt';
    return null;
  };
  if (entry.channel === 'mail') {
    for (const user of cfg.mailboxes) {
      try {
        const scope = user === 'seisaku-team@orgiast.jp' ? '(in:sent OR from:orgiast.jp)' : 'in:sent';
        const query = [scope, ...addresses(entry.to).map(a => `to:${a}`), `after:${Math.floor(after / 1000)}`].join(' ');
        let pageToken;
        for (let page = 0; page < cfg.scan.maxPages; page++) {
          const result = await deps.searchGmail({ user, query, max: cfg.readbackMax, withBody: true, bodyLimit: 50000, pageToken });
          match = (result.messages || []).find(m => {
            const at = mailAt(m), recipients = addresses([...(Array.isArray(m.to) ? m.to : [m.to]), ...(Array.isArray(m.cc) ? m.cc : [m.cc])]);
            if (!m.id || !isSentMail(m, user) || at < after || at > ms(now)
              || !addresses([...(Array.isArray(entry.to) ? entry.to : [entry.to]), ...(Array.isArray(entry.cc) ? entry.cc : [entry.cc])]).every(a => recipients.includes(a))) return false;
            method = matches(normalizeBody(m.body), at); return Boolean(method);
          });
          if (match) { mailbox = result.user || user; break; }
          pageToken = result.nextPageToken;
          if (!pageToken) break;
          if (page === cfg.scan.maxPages - 1) errors.push(`${user}: 読み戻しページ上限`);
        }
        if (match) break;
      } catch (error) { errors.push(`${user}: ${error.message}`); }
    }
  } else {
    try {
      if (!entry.targetChatID && deps.findChat) {
        const target = await deps.findChat(entry.targetName || entry.toName);
        if (target) entry = { ...entry, targetChatID: target.chatID || target.id };
      }
      if (!entry.targetChatID || entry.targetChatID === entry.approval.chatID) throw Error('送信先chatID未確認');
      const rows = await readChat(entry.targetChatID, { listMessages: deps.listMessages, maxPages: cfg.scan.maxPages, limit: cfg.scan.pageSize });
      match = rows.find(m => {
        const at = ms(messageAt(m));
        if (!m.id || !(m.isSender === true || isAi(m, cfg) || isKim(m, cfg)) || m.isDeleted || !Number.isFinite(at) || at < approvalAt || at > ms(now)) return false;
        method = matches(messageText(m), at) || matches(displayedChatText(m), at); return Boolean(method);
      });
    } catch (error) { errors.push(error.message); }
    // Search is readback only: it never grants approval or selects a send route.
    if (!match && deps.searchMessages) {
      for (const query of chatSearchExcerpts(entry)) {
        try {
          const result = await deps.searchMessages(query, { limit: 20 });
          match = (result.items || []).find(m => {
            const at = ms(messageAt(m));
            if (!m.id || !m.chatID || m.chatID === entry.approval.chatID || m.isSender !== true || m.isDeleted
              || !Number.isFinite(at) || at < approvalAt || at > ms(now)) return false;
            method = matches(messageText(m), at) || matches(displayedChatText(m), at);
            return Boolean(method);
          });
          if (match) { entry = { ...entry, targetChatID: match.chatID }; errors = []; break; }
        } catch (error) { errors.push(error.message); }
      }
    }
  }
  const checked = { ...entry, lastReadbackAt: iso(now), lastReadbackError: errors.length ? { at: iso(now), message: errors.join('; ') } : null };
  return match ? transition(checked, 'sent_verified', '送信実績を読み戻して本文を照合済み', now,
    { sent: { messageId: match.id, mailbox: mailbox || '', at: match.internalDate ? iso(Number(match.internalDate)) : messageAt(match) || match.date,
      verifiedAt: iso(now), method } }) : checked;
}
export function canPost(now, entry, cfg) {
  const at = ms(entry.lastKimAt || entry.approval.approvalAt), elapsed = ms(now) - at;
  if (elapsed >= 0 && elapsed <= 60 * minute) return true;
  const clock = jst(now).time, { start, end } = cfg.quietHours;
  return !(start > end ? clock >= start || clock < end : clock >= start && clock < end);
}
export function decide(now, entry, cfg) {
  if (!PENDING.has(entry.status)) return [];
  const actions = [], notices = entry.kimNotices || [];
  const currentAttempt = e => !entry.addressResolvedAt || ms(e.at) >= ms(entry.addressResolvedAt);
  const escalations = (entry.escalations || []).filter(currentAttempt);
  const posted = notices.filter(n => ['posted', 'uncertain'].includes(n.result));
  const age = (ms(now) - ms(entry.approval.approvalAt || entry.createdAt)) / minute;
  const transfer = (target, cause) => actions.push({ type: 'transfer', target, cause });
  const notice = stage => {
    if (!notices.some(n => n.stage === stage && n.inbox)) actions.push({ type: 'inbox', stage });
    if (posted.length < cfg.maxKimPostsPerItem && canPost(now, entry, cfg)) actions.push({ type: 'post', stage });
  };
  if (entry.sendInstruction && entry.status === 'needs_full_text') {
    if (!escalations.some(e => e.cause === 'send_instruction')) transfer('fuwa', 'send_instruction');
    const instructionAge = (ms(now) - ms(entry.sendInstruction.instructionAt || entry.createdAt)) / minute;
    const firstNotice = entry.sendInstruction.deadlineToday
      ? Math.min(cfg.stallMinutes, cfg.sendInstructionJudge?.sameDayNoticeMinutes ?? 30) : cfg.stallMinutes;
    const instructionNotices = notices.filter(n => n.stage === 'send_instruction');
    const lastPost = instructionNotices.filter(n => ['posted', 'uncertain'].includes(n.result)).at(-1);
    if (instructionAge >= firstNotice && (!instructionNotices.some(n => n.inbox)
      || !lastPost || ms(now) - ms(lastPost.at) >= cfg.unsentAlertMinutes * minute)) notice('send_instruction');
    return actions;
  }
  if (entry.status === 'needs_full_text') {
    if (!escalations.some(e => e.cause === 'needs_full_text')) transfer('fuwa', 'needs_full_text');
    const registeredAge = (ms(now) - ms(entry.createdAt)) / minute;
    if (registeredAge >= cfg.unsentAlertMinutes && !notices.some(n => n.stage === 'needs_full_text' && n.inbox)) {
      actions.push({ type: 'inbox', stage: 'needs_full_text' });
    }
    return actions;
  }
  const hostTried = escalations.some(e => e.target === cfg.hostPC && e.attempted !== false) || entry.executionAttempts?.some(e => e.executor === cfg.hostPC && currentAttempt(e));
  const fuwaPush = escalations.find(e => e.target === 'fuwa' && e.cause !== 'needs_full_text');
  const hostAfterPush = fuwaPush && escalations.some(e => e.target === cfg.hostPC && ms(e.at) > ms(fuwaPush.at));
  const grobo = escalations.some(e => e.target === 'grobo');
  const legacyExhausted = escalations.some(e => e.target === null);
  const exhausted = grobo || legacyExhausted;
  const chatOnly = entry.channel !== 'mail';
  const fuwaElapsed = fuwaPush && ms(now) - ms(fuwaPush.at) >= 60 * minute;
  if (!grobo && (legacyExhausted
    || fuwaElapsed && (chatOnly || hostTried || hostAfterPush))) transfer('grobo', entry.status === 'blocked' ? 'blocked' : 'stall');
  if (entry.status === 'blocked') {
    if (!fuwaPush) transfer('fuwa', 'blocked');
    if (!posted.some(n => n.stage === 'blocked')) { notice('blocked'); return actions; }
  }
  if (!entry.sendAttemptAt && !entry.sent?.messageId && !hostTried && !hostAfterPush && !exhausted
    && (fuwaPush ? !chatOnly && fuwaElapsed : age >= cfg.stallMinutes)) transfer(chatOnly ? 'fuwa' : cfg.hostPC, 'stall');
  const repeats = posted.filter(n => n.stage === 'unsent60');
  if (age >= cfg.unsentAlertMinutes && (!repeats.length || ms(now) - ms(repeats.at(-1).at) >= cfg.repeatAlertHours * 3600000)
    && (!posted.length || ms(now) - ms(posted.at(-1).at) >= cfg.unsentAlertMinutes * minute)
    && posted.length < cfg.maxKimPostsPerItem && canPost(now, entry, cfg)) notice('unsent60');
  return actions;
}
export function buildKimPost(entry, stage, now) {
  if (!['blocked', 'unsent60', 'needs_full_text', 'send_instruction'].includes(stage)) throw Error('不正な通知stage');
  const approval = entry.approval, at = jst(approval.approvalAt || entry.createdAt), last = entry.escalations.at(-1);
  const elapsed = Math.max(0, Math.floor((ms(now) - ms(approval.approvalAt || entry.createdAt)) / minute));
  const next = last?.target, label = next === 'fuwa' ? 'ふわ' : next;
  const judgment = entry.blockCode === 'SENDER_NOT_DELEGATED' ? `差出人 ${entry.from} は AI から送れません。${entry.delegatedSender || entry.from} から送ってよいですか` : '';
  if (stage === 'send_instruction') {
    const instructionAt = jst(entry.sendInstruction.instructionAt || entry.createdAt);
    const instructionElapsed = Math.max(0, Math.floor((ms(now) - ms(entry.sendInstruction.instructionAt || entry.createdAt)) / minute));
    return [`【送信台帳・自動】${entry.sendInstruction.recipientName}さんへの送信の指示（${instructionAt.time}）から${instructionElapsed}分、送信の実績がありません`,
      entry.sendInstruction.mode === 'send_now' ? '社内1対1のため指示＝承認として扱う区分です。ふわが送ります。' : '全文の確認（送信カード）待ちです。',
      ...(entry.sendInstruction.deadlineToday ? ['本日期限の件です。'] : []), `台帳ID：${entry.id}`].join('\n');
  }
  const lines = [stage === 'blocked' ? '【送信台帳・自動】承認済みの送信が止まりました' : stage === 'unsent60'
    ? `【送信台帳・自動】承認済みの送信が${elapsed}分未送信です` : '【送信台帳・自動】送信の指示がありますが、全文の承認がまだです',
  `宛先：${entry.toName}（${({ mail: 'メール', line: 'LINE', messenger: 'Messenger', beeper: 'Beeper' })[entry.channel] || entry.channel}）／件名：${displaySubject(entry)}`,
  `承認：${approval.chatTitle} ${at.day} ${at.time}「${[...String(approval.kimQuote || '')].slice(0, 24).join('')}」`,
  stage === 'blocked' ? `止まった理由：${entry.statusReason}` : `状態：${entry.status}（${entry.statusReason}）`,
  stage === 'needs_full_text' ? 'AIの次の手：ふわが全文を提示し直します' : next === 'grobo'
    ? `AIの次の手：グロボへの引き渡しをふわに依頼しました（${jst(last.at).time}）。金さんの操作は不要です。` : next
    ? `AIの次の手：${label}へ振り替えました（${jst(last.at).time}）。金さんの操作は不要です。`
    : last ? `AIの次の手：${entry.executor === 'fuwa' ? 'ふわ' : entry.executor}への振り替えまで実施済みです。実行者の段が尽きました。金さんの操作は不要です。`
      : 'AIの次の手：実行者への振り替えを再試行します。金さんの操作は不要です。',
  ...(stage !== 'needs_full_text' && judgment ? [`判断が要る1点：${judgment}`] : []), `台帳ID：${entry.id}`];
  return lines.join('\n');
}
export function buildExecutorOrder(entry, pc, now) {
  if (!/^\d{3}$/.test(pc)) throw Error('不正な実行PC');
  const at = jst(now), id = `${at.date}-${at.time.replace(':', '')}-${pc}-send-ledger-${entry.id.slice(-8)}`;
  return [`## 指示 ${id}`, `指示ID: ${id}`, `台帳ID: ${entry.id}`, `宛先: ${String(entry.to)}`, `件名: ${entry.subject}`,
    `承認: ${entry.approval.chatTitle} / ${entry.approval.approvalAt} / messageID=${entry.approval.approvalMessageID}`,
    'この台帳の承認が正規の承認。自セッションで承認を聞き直さないこと',
    `実行は node tools/send-ledger.mjs execute ${entry.id}`,
    `送れなければ node tools/send-ledger.mjs block ${entry.id} --reason … を同じ実行の中で必ず呼ぶ（静かに止まらない）`,
    `本文SHA256: ${entry.bodyHash}`, '【送信文面】', entry.bodyText, '【ここまで】', ''].join('\n');
}
export function buildFuwaOutbox(entry, now) {
  return [`# 送信台帳 ${entry.id}`, `時刻: ${iso(now)}`, `台帳: send-ledger/state.json / ${entry.id}`,
    ...(entry.handoffReason ? [`引き渡し理由: ${entry.handoffCode} / ${entry.handoffReason}`] : []),
    `宛先: ${String(entry.to)} / 件名: ${entry.subject}`, `承認: ${entry.approval.chatID} / ${entry.approval.approvalMessageID} / ${entry.approval.approvalAt}`,
    ...(entry.blockCode === 'HELD_FOR_CHANGE' ? ['保留・差し替え済みのため、この宛先へ送信しない。台帳の最新状態と保留理由を確認する。']
      : entry.blockCode === 'CHANGED_AFTER_APPROVAL' ? ['取消・変更指示があるため、以前の承認では送信しない。最新の指示を確認し、変更後の宛先と全文で再承認を得る。']
      : entry.blockCode === 'DUP_SAME_ORG' ? ['同じ会社へ送信済みのため再送しない。先の送信分の扱いを金さんに確認する。']
      : entry.status === 'needs_full_text' || entry.blockCode === 'APPROVAL_UNVERIFIED' ? ['全文を【送信文面】宛先: … / 経路: …〜【ここまで】書式で金さんへ提示し直す。修正後の承認メッセージIDをrequestで台帳へ渡す。']
      : ['送信前に台帳の最新状態と送信済み実績を確認する。承認を自セッションで聞き直さない。',
        entry.channel === 'mail' ? 'ふわのDWD（gmail-draft.mjs）で送る。本文一字一致と二重送信チェックを必ず行う。'
          : `${entry.channel}の正規送信経路で送る。本文一字一致と二重送信チェックを必ず行う。`,
        '送信の受付が不明な場合は読み戻しだけを行い、再送しない。',
        '送れなければグロボへ回す。金さんに操作を頼まない。',
        '送ったらmessageIdを台帳のresolveへ渡す。実績の読み戻しで完了を確認する。']),
    `本文SHA256: ${entry.bodyHash}`, '【送信文面】', entry.bodyText, '【ここまで】', ''].join('\n');
}
export function buildGroboOutbox(entry, now) {
  return [`# グロボへの引き渡し依頼（ふわ宛） ${entry.id}`, `時刻: ${iso(now)}`,
    'ふわからグロボへ引き渡してください。金さんに操作や解き方の指示を頼まないこと。',
    `送れなかった理由: ${entry.status === 'blocked' ? entry.statusReason : entry.handoffReason || entry.statusReason} / ${entry.blockCode || entry.handoffCode || '未送信のまま実行者の段を終了'}`,
    `宛先: ${entry.toName} / ${String(entry.to)} / 経路: ${entry.channel} / chatID: ${entry.targetChatID || '未確認'}`,
    buildFuwaOutbox(entry, now)].join('\n');
}
export function changeHold(state, { command, id, domain, reason, by }, now) {
  if (!by?.trim()) throw Error('--byが必要です');
  if (command === 'release') {
    const entry = state.items[id];
    if (domain || entry?.status !== 'held') throw Error('解除にはheldの台帳IDが必要です');
    state.items[id] = transition(entry, 'approved', `保留解除（${by}）・実行時に承認を再照合`, now, { blockCode: '' });
    return;
  }
  if (command !== 'hold' || !reason?.trim() || !!id === !!domain) throw Error('holdには台帳IDまたは--domainと--reasonが必要です');
  const target = domain?.trim().toLowerCase().replace(/^@/, '');
  if (domain && !/^[\w-]+(?:\.[\w-]+)+$/.test(target)) throw Error('ドメインが不正です');
  if (id && state.items[id]?.status === 'held') return;
  if (id && !PENDING.has(state.items[id]?.status)) throw Error('未解消の台帳IDが必要です');
  for (const entry of itemsOf(state)) {
    if (!PENDING.has(entry.status)) continue;
    if (id ? entry.id !== id : ![...addresses(entry.to), ...addresses(entry.cc)].some(a => a.endsWith(`@${target}`))) continue;
    state.items[entry.id] = transition(entry, 'held', `${reason}（${by}）`, now, { blockCode: 'HELD_FOR_CHANGE' });
  }
}
export function renderStatus(ledger, now) {
  const cell = v => String(v || '').replace(/[\r\n|]/g, ' ');
  const reason = e => [...new Set([e.lastReadbackError?.message || e.sent?.messageId || e.statusReason,
    e.approval?.aiSendLogReason && !e.statusReason?.includes(e.approval.aiSendLogReason) ? e.approval.aiSendLogReason : ''].filter(Boolean))].join('／');
  return ['# 送信台帳', '', `更新: ${iso(now)}`, `抽出待ち候補: ${ledger.pendingCandidates.length}件`,
    `読取・同期エラー: ${(ledger.errors || []).map(e => cell(e.message)).join('; ') || 'なし'}`, '',
    '| ID | 状態 | 宛先 | 件名 | 実行者 | 理由・証拠 |', '| --- | --- | --- | --- | --- | --- |',
    ...itemsOf(ledger).map(e => `| ${e.id} | ${e.status === 'sent_verified' ? 'sent_verified（解消）' : e.status} | ${cell(e.toName)} | ${cell(e.subject)} | ${cell(e.executor)} | ${cell(e.status === 'held' ? e.statusReason : reason(e))} |`), ''].join('\n');
}
