// State transitions and decisions. All I/O is supplied by the caller.
import { bodyHash, normalizeApprovedBody, normalizeBody, htmlToText, classifyKimReply, extractShownBlocks, sameRecipient, normalizeChannel } from './send-approval.mjs';

export const PENDING = new Set(['approved', 'executing', 'sent_unverified', 'blocked', 'needs_full_text']);
export const emptyLedger = () => ({ version: 1, items: {}, cursors: {}, pendingCandidates: [], llmUsageByDay: {}, inboxProcessed: [], errors: [] });
export const messageAt = m => m?.at || m?.timestamp || m?.ts || m?.createdAt;
export const messageText = m => /<\/?(?:p|div|br)\b/i.test(m?.text || '') ? htmlToText(m.text) : String(m?.text || '');
export const itemsOf = ledger => Object.values(ledger?.items || {});
const iso = now => new Date(now).toISOString();
const ms = value => new Date(value).getTime();
const minute = 60000;
export const hashBody = text => bodyHash(normalizeApprovedBody(text));
export const addresses = value => [...new Set((Array.isArray(value) ? value : [value || '']).flatMap(v => String(v).toLowerCase().match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []))].sort();
export const sameAddresses = (a, b) => JSON.stringify(addresses(a)) === JSON.stringify(addresses(b));
export const isAi = (m, cfg) => String(m?.senderID || '').startsWith(cfg.fuwaSenderPrefix || '@muse_assistant') || (cfg.aiSenderIDs || []).includes(m?.senderID);
export const isKim = (m, cfg) => (cfg.kimSenderIDs || []).includes(m?.senderID) && !m?.isDeleted && (!m?.type || m.type === 'TEXT');
export function jst(now) {
  const d = new Date(ms(now) + 9 * 3600000);
  return { date: d.toISOString().slice(0, 10).replaceAll('-', ''), time: d.toISOString().slice(11, 16), day: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` };
}
export function transition(entry, status, reason, now, extra = {}) {
  return { ...entry, ...extra, status, statusReason: reason, updatedAt: iso(now),
    history: [...(entry.history || []), { at: iso(now), from: entry.status, to: status, reason }] };
}
export async function readChat(chatID, { listMessages, maxPages = 10, limit = 100, stopAt } = {}) {
  const all = new Map(), cursors = new Set();
  let cursor;
  for (let i = 0; i < maxPages; i++) {
    const page = await listMessages(chatID, { limit, ...(cursor ? { cursor, direction: 'before' } : {}) });
    const rows = page.items || [];
    for (const m of rows) if (m.id && (!m.chatID || m.chatID === chatID)) all.set(String(m.id), { ...m, id: String(m.id), chatID });
    if (stopAt && all.has(String(stopAt))) break;
    const next = page.oldestCursor || page.nextCursor;
    if (!page.hasMore || !next || cursors.has(next) || !rows.length) break;
    cursors.add(next); cursor = next;
  }
  return [...all.values()].sort((a, b) => ms(messageAt(a)) - ms(messageAt(b)));
}
export async function getMessageById(chatID, messageID, deps) {
  return (await readChat(chatID, { ...deps, stopAt: messageID })).find(m => m.id === String(messageID)) || null;
}
export function extractBodyFromShown(text, { to, toName, channel } = {}) {
  const blocks = extractShownBlocks(messageText({ text }));
  const matching = blocks.filter(b => (!channel || normalizeChannel(b.channel) === normalizeChannel(channel))
    && (!to && !toName || sameRecipient(b.recipient, toName || (Array.isArray(to) ? to.join(',') : to)) || sameAddresses(b.recipient, to) && addresses(to).length));
  if (matching.length === 1) return matching[0].body;
  if (blocks.length) return null;
  const plain = messageText({ text });
  const framed = [...plain.matchAll(/(?:^|\n)(?:——+|---+)\s*\n([\s\S]*?)\n(?:——+|---+)(?=\s*(?:\n|$))/g)];
  if (framed.length === 1) return normalizeBody(framed[0][1]);
  const simple = [...plain.matchAll(/【送信文面】\s*\n([\s\S]*?)【ここまで】/g)];
  return simple.length === 1 ? normalizeBody(simple[0][1]) : null;
}
export async function verifyApproval(input, cfg, deps, now) {
  const a = input.approval || input;
  const approval = { chatID: a.chatID, chatTitle: a.chatTitle || a.chatID, approvalMessageID: a.approvalMessageID,
    shownMessageID: a.shownMessageID || '', verifiedBy: input.by || 'send-ledger', kind: 'instruction_only' };
  const fail = (reason, kind = 'instruction_only') => ({ ok: false, status: 'needs_full_text', reason, approval: { ...approval, kind, verifiedAt: null } });
  const messages = await readChat(a.chatID, { listMessages: deps.listMessages, maxPages: cfg.scan.maxPages, limit: cfg.scan.pageSize, stopAt: a.shownMessageID || a.approvalMessageID });
  const reply = messages.find(m => m.id === String(a.approvalMessageID));
  const shown = messages.find(m => m.id === String(a.shownMessageID));
  if (!reply || !isKim(reply, cfg)) return fail('金さん本人の承認メッセージを確認できません');
  Object.assign(approval, { approvalAt: messageAt(reply), kimQuote: messageText(reply) });
  if (!['mail', 'line', 'messenger', 'beeper'].includes(normalizeChannel(input.channel))) return fail('送信経路を確認できません');
  if (normalizeChannel(input.channel) === 'mail' && !addresses(input.to).length) return fail('送信先メールアドレスを確認できません');
  if (!shown || shown.isDeleted || !isAi(shown, cfg) || shown.type && shown.type !== 'TEXT') return fail('AIによる全文提示がありません');
  approval.shownAt = messageAt(shown);
  const delta = ms(messageAt(reply)) - ms(messageAt(shown));
  if (!Number.isFinite(delta) || delta <= 0 || delta > cfg.approvalMaxAgeHours * 3600000 || ms(messageAt(reply)) > ms(now)) return fail('提示と承認の時系列・有効期間が不正です');
  const between = messages.filter(m => !m.isDeleted && ms(messageAt(m)) > ms(messageAt(shown)) && ms(messageAt(m)) < ms(messageAt(reply)));
  const classification = classifyKimReply(messageText(reply), { directlyAfterShow: between.length === 0 });
  // The shared classifier does not classify every colloquial edit/send spelling.
  const edit = /外して|除いて|削って|削除して|訂正|追記|追加して/.test(messageText(reply));
  if (edit || classification.kind === 'EDIT_REQUEST') return fail('修正後の全文の再提示が必要です', 'edit');
  const colloquial = /^(?:それで|これで)?おくって[。！!\s]*$/.test(messageText(reply));
  if (classification.kind !== 'APPROVE' && !colloquial) return fail(classification.reason);
  const body = normalizeBody(input.bodyText);
  if (!body || !normalizeBody(messageText(shown)).includes(body)) return fail('提示本文と送信本文が一字一致しません', 'summary_only');
  const blocks = extractShownBlocks(messageText(shown));
  if (blocks.length) {
    const extracted = extractBodyFromShown(shown.text, input);
    if (extracted === null || normalizeBody(extracted) !== body) return fail('宛先・経路または提示全文と一致しません', 'summary_only');
    const block = blocks.find(b => normalizeBody(b.body) === body);
    if (addresses(block?.recipient).length && !sameAddresses(block.recipient, input.to)) return fail('提示のメール宛先と一致しません');
  }
  // Later revocations/replacements cannot be bypassed by supplying an old ID.
  const later = messages.filter(m => ms(messageAt(m)) > ms(messageAt(reply)) && ms(messageAt(m)) <= ms(now));
  if (later.some(m => isKim(m, cfg) && ['REJECT', 'EDIT_REQUEST'].includes(classifyKimReply(messageText(m)).kind))) return fail('承認後に取消・修正指示があります', 'edit');
  if (later.some(m => isAi(m, cfg) && extractShownBlocks(messageText(m)).some(b => sameRecipient(b.recipient, input.toName || String(input.to))))) return fail('後の全文提示があります。最新版の承認が必要です', 'edit');
  return { ok: true, status: 'approved', reason: 'Beeperの全文提示と金さんの承認を照合済み', lastKimAt: messageAt(messages.filter(m => isKim(m, cfg) && ms(messageAt(m)) <= ms(now)).at(-1)),
    approval: { ...approval, verifiedAt: iso(now), kind: 'full' } };
}
export function createEntry(input, verified, cfg, now) {
  const id = `sl-${jst(verified.approval.approvalAt || now).date}-${bodyHash(`${verified.approval.chatID}:${verified.approval.approvalMessageID}`).slice(0, 8)}`;
  return { id, channel: normalizeChannel(input.channel || 'beeper'), to: input.to || '', cc: input.cc || [], toName: input.toName || String(input.to || '宛先未確認'),
    from: input.from || cfg.mailboxes[0], subject: input.subject || '', threadId: input.threadId || '', draftId: input.draftId || '',
    bodyText: input.bodyText || '', bodyHash: hashBody(input.bodyText), caseName: input.caseName || '', approval: verified.approval,
    source: input.source || 'cli', status: verified.status, statusReason: verified.reason, blockCode: '', executor: cfg.executorLadder[0],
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
export async function readback(entry, cfg, deps, now) {
  if (!PENDING.has(entry.status) || !entry.bodyText || !entry.approval.approvalAt) return entry;
  const after = ms(entry.approval.approvalAt) - 5 * minute;
  const expected = normalizeBody(entry.bodyText), prefix = expected.slice(0, 64);
  let match, mailbox, errors = [];
  if (entry.channel === 'mail') {
    for (const user of cfg.mailboxes) {
      try {
        const quote = s => `"${String(s).replace(/["\\]/g, ' ')}"`;
        const query = ['in:sent', ...addresses(entry.to).map(a => `to:${a}`), `after:${Math.floor(after / 1000)}`,
          ...(entry.subject ? [`subject:${quote(entry.subject)}`] : [])].join(' ');
        let pageToken;
        for (let page = 0; page < cfg.scan.maxPages; page++) {
          const result = await deps.searchGmail({ user, query, max: cfg.readbackMax, withBody: true, bodyLimit: Math.max(expected.length + 1024, 4000), pageToken });
          match = (result.messages || []).find(m => {
            const at = m.internalDate ? Number(m.internalDate) : ms(m.at || m.date);
            const body = normalizeBody(m.body);
            return m.id && (!m.labels || m.labels.includes('SENT')) && at >= after && at <= ms(now)
              && sameAddresses(m.to, entry.to) && sameAddresses(m.cc, entry.cc) && (!entry.subject || m.subject === entry.subject)
              && body.startsWith(prefix) && body === expected;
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
      if (!entry.targetChatID) throw Error('送信先chatID未確認');
      const rows = await readChat(entry.targetChatID, { listMessages: deps.listMessages, maxPages: cfg.scan.maxPages, limit: cfg.scan.pageSize });
      match = rows.find(m => m.isSender === true && !m.isDeleted && ms(messageAt(m)) >= after && ms(messageAt(m)) <= ms(now)
        && normalizeBody(messageText(m)).startsWith(prefix) && normalizeBody(messageText(m)) === expected);
    } catch (error) { errors.push(error.message); }
  }
  const checked = { ...entry, lastReadbackAt: iso(now), lastReadbackError: errors.length ? { at: iso(now), message: errors.join('; ') } : null };
  return match ? transition(checked, 'sent_verified', '送信実績を読み戻して本文を照合済み', now,
    { sent: { messageId: match.id, mailbox: mailbox || '', at: match.internalDate ? iso(Number(match.internalDate)) : messageAt(match) || match.date,
      verifiedAt: iso(now), method: entry.channel === 'mail' ? 'gmail-sent' : 'beeper-readback' } }) : checked;
}
export function canPost(now, entry, cfg) {
  const at = ms(entry.lastKimAt || entry.approval.approvalAt), elapsed = ms(now) - at;
  if (elapsed >= 0 && elapsed <= 60 * minute) return true;
  const clock = jst(now).time, { start, end } = cfg.quietHours;
  return !(start > end ? clock >= start || clock < end : clock >= start && clock < end);
}
export function decide(now, entry, cfg) {
  if (!PENDING.has(entry.status)) return [];
  const actions = [], notices = entry.kimNotices || [], escalations = entry.escalations || [];
  const posted = notices.filter(n => ['posted', 'uncertain'].includes(n.result));
  const age = (ms(now) - ms(entry.approval.approvalAt || entry.createdAt)) / minute;
  const next = () => cfg.executorLadder[cfg.executorLadder.indexOf(entry.executor) + 1] || null;
  const transfer = (target, cause) => actions.push({ type: 'transfer', target, cause });
  const notice = stage => {
    if (!notices.some(n => n.stage === stage && n.inbox)) actions.push({ type: 'inbox', stage });
    if (posted.length < cfg.maxKimPostsPerItem && canPost(now, entry, cfg)) actions.push({ type: 'post', stage });
  };
  if (entry.status === 'needs_full_text') {
    if (!escalations.some(e => e.cause === 'needs_full_text')) transfer('fuwa', 'needs_full_text');
    if (age >= cfg.unsentAlertMinutes && !posted.some(n => n.stage === 'needs_full_text')) notice('needs_full_text');
    return actions;
  }
  const blockedHandled = escalations.some(e => e.cause === 'blocked' && ms(e.at) >= ms(entry.blockedAt || entry.updatedAt));
  if (entry.status === 'blocked' && !blockedHandled) transfer(next(), 'blocked');
  if (entry.status === 'blocked' && !posted.some(n => n.stage === 'blocked')) {
    notice('blocked');
    if (actions.some(a => a.type === 'post')) return actions;
  }
  if (entry.status === 'approved' && age >= cfg.stallMinutes && !escalations.length) transfer(entry.executor, 'stall');
  const repeats = posted.filter(n => n.stage === 'unsent60');
  if (age >= cfg.unsentAlertMinutes && (!repeats.length || ms(now) - ms(repeats.at(-1).at) >= cfg.repeatAlertHours * 3600000)
    && posted.length < cfg.maxKimPostsPerItem && canPost(now, entry, cfg)) {
    if (!actions.some(a => a.type === 'transfer')) transfer(next(), 'unsent60');
    notice('unsent60');
  }
  return actions;
}
export function buildKimPost(entry, stage, now) {
  if (!['blocked', 'unsent60', 'needs_full_text'].includes(stage)) throw Error('不正な通知stage');
  const approval = entry.approval, at = jst(approval.approvalAt || entry.createdAt), last = entry.escalations.at(-1);
  const elapsed = Math.max(0, Math.floor((ms(now) - ms(approval.approvalAt || entry.createdAt)) / minute));
  const next = last?.target, label = next === 'fuwa' ? 'ふわ' : next;
  const judgment = entry.blockCode === 'SENDER_NOT_DELEGATED' ? '委任済みの差出人へ変更してよいですか' : !next ? '次の実行者への引き継ぎ方針を決める必要があります' : '';
  const lines = [stage === 'blocked' ? '【送信台帳・自動】承認済みの送信が止まりました' : stage === 'unsent60'
    ? `【送信台帳・自動】承認済みの送信が${elapsed}分未送信です` : '【送信台帳・自動】送信の指示がありますが、全文の承認がまだです',
  `宛先：${entry.toName}（${entry.channel}）／件名：${entry.subject}`,
  `承認：${approval.chatTitle} ${at.day} ${at.time}「${[...String(approval.kimQuote || '')].slice(0, 24).join('')}」`,
  stage === 'blocked' ? `止まった理由：${entry.statusReason}` : `状態：${entry.status}（${entry.statusReason}）`,
  stage === 'needs_full_text' ? 'AIの次の手：ふわが全文を提示し直します' : next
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
    `宛先: ${String(entry.to)} / 件名: ${entry.subject}`, `承認: ${entry.approval.chatID} / ${entry.approval.approvalMessageID} / ${entry.approval.approvalAt}`,
    ...(entry.status === 'needs_full_text' ? ['全文を【送信文面】宛先: … / 経路: …〜【ここまで】書式で金さんへ提示し直す。修正後の承認メッセージIDをrequestで台帳へ渡す。']
      : ['送信前に台帳の最新状態と送信済み実績を確認する。承認を自セッションで聞き直さない。',
        'ふわのDWD（gmail-draft.mjs）で送る。本文一字一致と二重送信チェックを必ず行う。',
        '送信の受付が不明な場合は読み戻しだけを行い、再送しない。',
        '送れなければグロボへ回す。金さんに操作を頼まない。',
        '送ったらmessageIdを台帳のresolveへ渡す。実績の読み戻しで完了を確認する。']),
    `本文SHA256: ${entry.bodyHash}`, '【送信文面】', entry.bodyText, '【ここまで】', ''].join('\n');
}
export function renderStatus(ledger, now) {
  const cell = v => String(v || '').replace(/[\r\n|]/g, ' ');
  return ['# 送信台帳', '', `更新: ${iso(now)}`, `抽出待ち候補: ${ledger.pendingCandidates.length}件`,
    `読取・同期エラー: ${(ledger.errors || []).map(e => cell(e.message)).join('; ') || 'なし'}`, '',
    '| ID | 状態 | 宛先 | 件名 | 実行者 | 理由・証拠 |', '| --- | --- | --- | --- | --- | --- |',
    ...itemsOf(ledger).map(e => `| ${e.id} | ${e.status === 'sent_verified' ? 'sent_verified（解消）' : e.status} | ${cell(e.toName)} | ${cell(e.subject)} | ${cell(e.executor)} | ${cell(e.lastReadbackError?.message || e.sent?.messageId || e.statusReason)} |`), ''].join('\n');
}
