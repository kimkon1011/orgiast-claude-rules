#!/usr/bin/env node
export const GATE_CONTRACT = {"name":"send-ledger","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"send-ledger"}]};
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { classifyKimReply, extractShownBlocks, normalizeBody, normalizeChannel, normalizeRecipient } from './lib/send-approval.mjs';
import { loadConfig as loadLedgerConfig, reserveApprovals } from './lib/send-ledger-reserve.mjs';
import { nextStepsOutput } from './lib/send-unblock.mjs';
import { judgeInstruction, classifyRecipient, decideMode } from './lib/send-instruction-judge.mjs';
import { PENDING, emptyLedger, itemsOf, messageAt, messageText, isKim, isAi, readChat, getMessageById, extractBodyFromShown,
  verifyApproval, recheckApproval, changeHold, createEntry, transition, readback, decide, buildKimPost, buildExecutorOrder, buildFuwaOutbox, buildGroboOutbox, renderStatus,
  hashBody, addresses, recipientKey, sameAddresses, jst, extractExcerpts, supersedeRelated, reconcileSuperseded, isInternalRecipient,
  resolveAddress, applyResolvedAddress, mailAt, parseOrder } from './lib/send-ledger.mjs';
export { reserveApprovals };

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const iso = now => new Date(now).toISOString();
const approvalReadOptions = (cfg, deps, now) => ({ listMessages: deps.listMessages,
  maxPages: cfg.scan.maxPagesForApproval ?? 200, limit: cfg.scan.pageSize,
  notBefore: new Date(Date.parse(now) - (cfg.approvalMaxAgeHours + 2) * 3600000).toISOString() });
export function loadConfig() {
  return { ...loadLedgerConfig(),
    sendInstructionJudge: readJson(new URL('../config/send-instruction-judge.json', import.meta.url)) };
}
export function ledgerDirectory({ home = process.env.ORGIAST_HOME || os.homedir(), env = process.env } = {}) {
  return env.SEND_LEDGER_HOME || path.join(home, '.claude', 'send-ledger');
}
export function loadLedger(dir) {
  try { const state = readJson(path.join(dir, 'state.json')); if (!state.items || state.version !== 1) throw Error('台帳形式不正'); return state; }
  catch (e) { if (e.code !== 'ENOENT') throw e; return emptyLedger(); }
}
export function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content, { mode: 0o600 }); fs.renameSync(temp, file);
}
export async function withLedgerLock(dir, fn) {
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, 'state.lock');
  let fd;
  try { fd = fs.openSync(lock, 'wx'); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const recovery = `${lock}.recovery`;
    let recoveryFd;
    try {
      recoveryFd = fs.openSync(recovery, 'wx');
      let dead = false;
      try {
        const owner = readJson(lock);
        if (Number.isSafeInteger(owner.pid) && owner.pid > 0) {
          try { process.kill(owner.pid, 0); } catch (probe) { dead = probe.code === 'ESRCH'; }
        }
      } catch { /* An incomplete lock is not proof that its owner died. */ }
      if (!dead) throw failure('LEDGER_BUSY', '送信台帳を別の実行が更新中です（state.lock）');
      // Recover under a second exclusive lock so another recoverer cannot rename a new owner's lock.
      fs.renameSync(lock, `${lock}.abandoned.${Date.now()}.${process.pid}`);
      fd = fs.openSync(lock, 'wx');
    } finally {
      if (recoveryFd !== undefined) { fs.closeSync(recoveryFd); fs.unlinkSync(recovery); }
    }
  }
  fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  try { return await fn(); } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}
function noteError(state, scope, error, now) {
  state.errors = [...state.errors.filter(e => e.scope !== scope), { at: iso(now), scope, message: error.message }].slice(-50);
}
function clearError(state, scope) {
  state.errors = state.errors.filter(e => e.scope !== scope);
}
export async function registerApproval(state, input, cfg, deps, now) {
  if (!input.sendInstruction && isInternalRecipient(input, cfg)) {
    deps.emit?.(`${iso(now)} intake-discard internal-recipient ${input.toName || input.to || ''}`);
    return null;
  }
  const approval = input.approval || input;
  const key = recipientKey(input), approvalId = String(approval.approvalMessageID);
  const sameApproval = itemsOf(state).filter(e => e.approval.chatID === approval.chatID
    && (String(e.approval.approvalMessageID) === approvalId
      || e.history?.some(h => h.previousApprovalMessageID != null && String(h.previousApprovalMessageID) === approvalId)));
  const existing = sameApproval.find(e => recipientKey(e) === key);
  if (existing) return existing;
  // Never trust status, verifiedAt, sent, or history in inbox/CLI input.
  const verified = await verifyApproval(input, cfg, deps, now);
  const limit = verified.approval.recipientLimit ?? 1;
  if (new Set(sameApproval.map(recipientKey)).size >= limit) {
    return { id: null, status: 'needs_full_text', statusReason: '承認の宛先数の上限（' + limit + '）に達しています' };
  }
  const entry = createEntry(input, verified, cfg, now);
  if (state.items[entry.id]) return { id: null, status: 'needs_full_text', statusReason: '台帳IDが既存の宛先と重複しています' };
  if (entry.approval.shownMessageID && entry.approval.approvalAt) {
    const shown = await getMessageById(entry.approval.chatID, entry.approval.shownMessageID, approvalReadOptions(cfg, deps, now));
    if (shown && isAi(shown, cfg) && !shown.isDeleted && Date.parse(messageAt(shown)) < Date.parse(entry.approval.approvalAt)) {
      entry.excerpts = extractExcerpts(messageText(shown), entry.approval.kimQuote);
      entry.isThreadReply = /既存[^\n。]*スレッド[^\n。]*返信/.test(messageText(shown));
      const first = normalizeBody(messageText(shown)).split('\n')[0];
      if (first.length < 65 && /(?:様|さん|御中)[\s、,]*$/.test(first)) entry.presentedToName = first;
    }
  }
  if (input.targetChatID) entry.targetChatID = input.targetChatID;
  const previous = itemsOf(state).filter(e => e.approval.chatID === entry.approval.chatID && e.approval.shownMessageID
    && e.approval.shownMessageID === entry.approval.shownMessageID && e.bodyHash === entry.bodyHash && recipientKey(e) === key);
  if (previous.some(e => e.sent?.messageId || e.sendAttemptAt)) {
    entry.status = 'needs_full_text'; entry.statusReason = 'この提示の承認は既に送信に使用済みです'; entry.approval.verifiedAt = null;
  }
  const old = previous.find(e => ['needs_full_text', 'approved', 'blocked'].includes(e.status) && !e.sendAttemptAt && !e.sent?.messageId);
  if (entry.status === 'approved' && old && old.status !== 'needs_full_text') {
    // A clarification of the same shown send updates that one row. It is not
    // evidence of an actual later send, so do not mark it superseded.
    entry.id = old.id; entry.createdAt = old.createdAt;
    entry.escalations = old.escalations; entry.kimNotices = old.kimNotices;
    entry.history = [...old.history, { at: iso(now), from: old.status, to: 'approved', reason: verified.reason,
      previousApprovalMessageID: old.approval.approvalMessageID }];
  }
  state.items[entry.id] = entry;
  supersedeRelated(state, entry, now);
  deps.emit?.(`${iso(now)} intake ${entry.id} ${entry.status}`);
  return entry;
}
const candidatePattern = /送って|おくって|送信して|この文(?:面|案)で.+へ送信する|それで(?:お|送)|これで|承認|\bOK\b|オッケー|すすめて|進めて|^はい[。！!\s]*$/i;
function candidateKind(reply, directlyAfterShow) {
  const text = messageText(reply), classification = classifyKimReply(text, { directlyAfterShow });
  if (['REJECT', 'QUESTION', 'IDENTITY_ONLY', 'DATETIME_ONLY'].includes(classification.kind)) return false;
  return classification.kind === 'APPROVE' || candidatePattern.test(text) && /送って|おくって|送信して|すすめて|進めて|この文(?:面|案)で.+へ送信する/.test(text);
}
function deterministicInput(candidate) {
  const shown = candidate.shown, blocks = extractShownBlocks(messageText(shown));
  if (blocks.length !== 1) return null;
  const b = blocks[0], text = messageText(shown), channel = normalizeChannel(b.channel);
  const explicitTo = text.match(/(?:^|\n)(?:To|宛先(?:アドレス)?|メールアドレス)[:：]\s*([^\n]+)/i)?.[1];
  const to = channel === 'mail' ? addresses(b.recipient).length ? addresses(b.recipient) : addresses(explicitTo) : b.recipient;
  return { isExternalSend: true, channel, to, toName: b.recipient, subject: text.match(/(?:^|\n)件名[:：]\s*([^\n]+)/)?.[1] || '',
    bodyText: b.body, kind: 'full', shownMessageID: shown.id };
}
export function presentationCandidates(history, reply, cfg) {
  const ai = history.filter(s => isAi(s, cfg) && !s.isDeleted);
  const latest = ai.at(-1);
  const name = normalizeRecipient(messageText(reply).match(/この文(?:面|案)で(.+?)へ/)?.[1] || '').replace(/グループ$/, '').replace(/^(?:LINE|Messenger|Beeper)$/i, '');
  const referredTime = messageText(latest).match(/(\d{1,2}:\d{2})に.*(?:出した|提示)/)?.[1];
  const rank = s => {
    const text = messageText(s), first = normalizeBody(text).split('\n')[0];
    const full = /【送信文面】/.test(text) || /(?:^|\n)(?:---+|——+)\s*\n[\s\S]{150,}?\n(?:---+|——+)/.test(text)
      || text.length >= 40 && first.length < 65 && /(?:様|さん|御中)[\s、,]*$/.test(first)
      || text.length >= 150 && /^(?:件名[:：]|株式会社|有限会社)/.test(first);
    const named = name && normalizeRecipient(text).includes(name);
    const referenced = /提示済み|この版で送|\d{1,2}:\d{2}に.*(?:出した|提示)/.test(text) && /[「『][^」』]{40,}[」』]/.test(text);
    return (named ? 8 : 0) + (full ? 4 : 0) + (referenced ? 6 : 0) + (full && referredTime && jst(messageAt(s)).time === referredTime.padStart(5, '0') ? 16 : 0);
  };
  const preferred = ai.filter(s => rank(s)).reverse().sort((a, b) => rank(b) - rank(a));
  return [...new Map([latest, ...preferred].filter(Boolean).map(s => [s.id, s])).values()].slice(0, 5);
}
export async function autoIntake(state, cfg, deps, now) {
  state.kimActivity ||= {};
  const candidates = new Map(state.pendingCandidates.map(c => [c.key, c]));
  const chats = await deps.discoverChats(now);
  for (const chat of chats) {
    try {
      const rows = await readChat(chat.chatID, { listMessages: deps.listMessages, maxPages: cfg.scan.maxPages, limit: cfg.scan.pageSize });
      const previous = state.cursors[chat.chatID];
      const cutoff = previous?.at || iso(new Date(now).getTime() - cfg.scan.lookbackHours * 3600000);
      const eligible = rows.filter(m => new Date(messageAt(m)).getTime() <= new Date(now).getTime());
      for (let i = 0; i < eligible.length; i++) {
        const m = eligible[i];
        if (isKim(m, cfg)) state.kimActivity[chat.chatID] = messageAt(m);
        if (!isKim(m, cfg) || Date.parse(messageAt(m)) < Date.parse(cutoff)
          || messageAt(m) === previous?.at && String(m.id) === previous.id) continue;
        const judged = judgeInstruction(messageText(m), { config: cfg.sendInstructionJudge || {} });
        const directInstruction = judged.kind === 'send_instruction' && judged.recipientCount === 1;
        if (!directInstruction && !candidatePattern.test(messageText(m))) continue;
        if (itemsOf(state).some(e => e.approval.chatID === chat.chatID && e.approval.approvalMessageID === m.id)) continue;
        const history = eligible.slice(0, i).filter(s => Date.parse(messageAt(m)) - Date.parse(messageAt(s)) <= cfg.scan.lookbackHours * 3600000);
        const shown = history.findLast(s => isAi(s, cfg) && !s.isDeleted);
        if (!directInstruction && !candidateKind(m, eligible[i - 1]?.id === shown?.id)) continue;
        const key = `${chat.chatID}:${m.id}`;
        const shownCandidates = presentationCandidates(history, m, cfg);
        const contexts = Object.fromEntries(shownCandidates.map(s => [s.id, history.filter(h => isAi(h, cfg) && Date.parse(messageAt(h)) < Date.parse(messageAt(s))
          && Date.parse(messageAt(s)) - Date.parse(messageAt(h)) < 3 * 60000).slice(-1).map(h => messageText(h).split('\n\n')[0]).join('\n')]));
        candidates.set(key, { key, chat, reply: m, shown, shownCandidates, contexts, instruction: directInstruction ? judged : null,
          previousKimAt: messageAt(history.findLast(h => isKim(h, cfg))) });
      }
      if (eligible.length) state.cursors[chat.chatID] = { at: messageAt(eligible.at(-1)), id: eligible.at(-1).id };
      clearError(state, `scan:${chat.chatID}`);
    } catch (error) { noteError(state, `scan:${chat.chatID}`, error, now); }
  }
  const work = [];
  for (const candidate of candidates.values()) {
    if (candidate.instruction) {
      const judged = candidate.instruction;
      const recipientClass = classifyRecipient(judged.recipientName, { channel: judged.channel, recipientCount: judged.recipientCount, config: cfg.sendInstructionJudge || {} });
      const mode = decideMode(judged, recipientClass, { channel: judged.channel }).mode;
      work.push({ candidate, extracted: { isExternalSend: true, kind: 'instruction_only', toName: judged.recipientName, to: judged.recipientName,
        channel: judged.channel || 'beeper', sendInstruction: { recipientName: judged.recipientName, recipientClass, mode,
          deadlineToday: judged.deadlineToday, requestedItems: judged.requestedItems, instructionAt: messageAt(candidate.reply) } } });
    } else if (!candidate.shown) work.push({ candidate, extracted: { isExternalSend: true, kind: 'instruction_only' } });
    else {
      const extracted = deterministicInput(candidate);
      if (extracted) work.push({ candidate, extracted });
    }
  }
  const unresolved = [...candidates.values()].filter(c => !c.instruction && c.shown && !work.some(w => w.candidate.key === c.key));
  state.pendingCandidates = [...candidates.values()]; // Persist candidates before saving the advanced scan cursor/budget.
  const day = jst(now).date;
  state.llmUsageByDay[day] ||= 0;
  let extractionComplete = true;
  for (let i = 0; i < unresolved.length; i += Math.min(8, cfg.scan.batchSize)) {
    const batch = unresolved.slice(i, i + Math.min(8, cfg.scan.batchSize));
    const result = new Array(batch.length);
    for (const provider of [cfg.llmProvider, cfg.llm2Provider]) {
      const missing = batch.map((candidate, index) => ({ candidate, index })).filter(({ index }) => typeof result[index]?.isExternalSend !== 'boolean');
      if (!missing.length) break;
      if (state.llmUsageByDay[day] >= cfg.dailyLlmBudget) break;
      state.llmUsageByDay[day]++;
      await deps.save(state, now);
      try {
        const extracted = await deps.extract(missing.map(({ candidate: c }) => ({ id: c.key, shownMessageID: c.shown.id, shown: messageText(c.shown),
          candidates: (c.shownCandidates || [c.shown]).map(s => ({ shownMessageID: s.id, at: messageAt(s), text: messageText(s) })), instruction: messageText(c.reply) })), provider);
        if (!Array.isArray(extracted) || extracted.length !== missing.length) throw Error('LLM抽出形式不正');
        extracted.forEach((raw, index) => { if (typeof raw?.isExternalSend === 'boolean') result[missing[index].index] = raw; });
        if (extracted.some(raw => typeof raw?.isExternalSend !== 'boolean')) throw Error(extracted.find(raw => raw?.error)?.error || 'LLM抽出形式不正');
      } catch (error) { noteError(state, 'extraction', error, now); }
    }
    if (batch.some((_, index) => typeof result[index]?.isExternalSend !== 'boolean')) extractionComplete = false;
    for (let n = 0; n < batch.length; n++) {
      const raw = result[n];
      if (!raw || typeof raw.isExternalSend !== 'boolean') continue;
      work.push({ candidate: batch[n], extracted: { ...raw, to: raw.toAddress || raw.recipientName,
        toName: raw.recipientName, bodyText: raw.bodyVerbatim } });
    }
  }
  for (const { candidate: c, extracted: x } of work) {
    if (x.isExternalSend === false) { candidates.delete(c.key); clearError(state, `candidate:${c.key}`); continue; }
    try {
      const input = { ...x, source: 'auto-intake', approval: { chatID: c.chat.chatID, chatTitle: c.chat.name || c.chat.chatID,
        approvalMessageID: c.reply.id, shownMessageID: x.shownMessageID || c.shown?.id } };
      const sources = c.shownCandidates || [c.shown];
      let selected = sources.find(s => s?.id === String(input.approval.shownMessageID));
      // A cached summary may point at the self-check after a replacement. Recover
      // only the unique addressed presentation since Kim's preceding message.
      // Keep summary/edit status: this supplies readback excerpts, not approval.
      if (!input.bodyText && /下の(?:差し替え文面|訂正文)/.test(messageText(c.reply)) && c.previousKimAt) {
        const presentations = sources.filter(s => {
          const text = messageText(s), first = normalizeBody(text).split('\n')[0];
          return Date.parse(messageAt(s)) > Date.parse(c.previousKimAt) && text.length >= 40
            && first.length < 65 && /(?:様|さん|御中)[\s、,]*$/.test(first);
        });
        if (presentations.length === 1) { selected = presentations[0]; input.approval.shownMessageID = selected.id; }
      }
      // A model can copy the right body but return the adjacent explanation's ID.
      // Repair only a unique verbatim source among the already bounded candidates.
      if (input.bodyText && (!selected || !normalizeBody(messageText(selected)).includes(normalizeBody(input.bodyText)))) {
        const exact = sources.filter(s => normalizeBody(messageText(s)).includes(normalizeBody(input.bodyText)));
        if (exact.length === 1) { selected = exact[0]; input.approval.shownMessageID = selected.id; }
      }
      if (x.shownMessageID && !(c.shownCandidates || [c.shown]).some(s => s?.id === String(x.shownMessageID))) {
        if (!selected || selected.id !== input.approval.shownMessageID) { input.approval.shownMessageID = c.shown?.id; input.bodyText = ''; }
      }
      const context = c.contexts?.[selected?.id] || '';
      const route = `${messageText(c.reply)}\n${context}`.match(/Messenger|LINE|Beeper/i)?.[0];
      if (route) input.channel = normalizeChannel(route);
      const targetName = context.match(/(?:Messenger|LINE|Beeper)(?:グループ)?[「『]([^」』]+)[」』]/i)?.[1];
      if (targetName) input.targetName = targetName;
      if (normalizeChannel(input.channel) === 'mail') {
        input.to = addresses(input.to).filter(a => addresses(messageText(selected)).includes(a));
        input.bodyText = normalizeBody(String(input.bodyText || '').replace(/^件名[:：][^\n]*\n/, ''));
      }
      if (x.kind !== 'full' || !['mail', 'line', 'messenger', 'beeper'].includes(normalizeChannel(x.channel))) input.bodyText = '';
      const e = await registerApproval(state, input, cfg, deps, now);
      if (!e?.id) { candidates.delete(c.key); continue; }
      e.isThreadReply ||= /既存[^\n。]*スレッド[^\n。]*返信/.test(context);
      e.lastKimAt = state.kimActivity[c.chat.chatID] || messageAt(c.reply);
      candidates.delete(c.key);
      clearError(state, `candidate:${c.key}`);
    } catch (error) { noteError(state, `candidate:${c.key}`, error, now); }
  }
  state.pendingCandidates = [...candidates.values()];
  if (extractionComplete) clearError(state, 'extraction');
  for (const e of itemsOf(state)) if (state.kimActivity[e.approval.chatID]) e.lastKimAt = state.kimActivity[e.approval.chatID];
}
export async function flushNotices(state, cfg, deps, now) {
  const groups = new Map();
  for (const current of itemsOf(state).filter(e => e.pendingNotice)) {
    const entry = state.items[current.id] = await readback(current, cfg, deps, now);
    supersedeRelated(state, entry, now);
    if (!PENDING.has(entry.status) || entry.status === 'needs_full_text' && !entry.sendInstruction) { delete entry.pendingNotice; continue; }
    const stage = entry.pendingNotice.stage;
    if (!decide(now, entry, cfg).some(a => a.type === 'post' && a.stage === stage)) { delete entry.pendingNotice; continue; }
    if (!groups.has(entry.approval.chatID)) groups.set(entry.approval.chatID, []);
    groups.get(entry.approval.chatID).push(entry.id);
  }
  for (const [chatID, ids] of groups) {
    // Read again for each chat immediately before reconstructing its exact gate payload.
    const entries = [];
    for (const id of ids) {
      const entry = state.items[id] = await readback(state.items[id], cfg, deps, deps.clock?.() || now);
      supersedeRelated(state, entry, now);
      if (PENDING.has(entry.status) && (entry.status !== 'needs_full_text' || entry.sendInstruction) && entry.pendingNotice) entries.push(entry);
      else delete entry.pendingNotice;
    }
    if (!entries.length) continue;
    const stages = Object.fromEntries(entries.map(e => [e.id, e.pendingNotice.stage]));
    for (const entry of entries) {
      entry.pendingNotice.at = iso(now);
      entry.kimNotices.push({ at: iso(now), stage: entry.pendingNotice.stage, chatID, result: 'uncertain' });
    }
    await deps.save(state, now);
    try {
      const text = entries.map(e => buildKimPost(e, stages[e.id], now)).join('\n\n');
      const result = await deps.post({ chatID, text, sendLedgerGate: { ids: entries.map(e => e.id), stages } });
      if (!result?.ok) throw Error('Beeper投稿の受付を確認できません');
      for (const entry of entries) {
        Object.assign(entry.kimNotices.at(-1), { result: 'posted', messageID: result.pendingMessageID });
        deps.emit?.(`${iso(now)} notice ${entry.id} ${stages[entry.id]}`);
      }
      clearError(state, `post:${chatID}`);
    } catch (error) { noteError(state, `post:${chatID}`, error, now); }
    finally {
      for (const entry of entries) delete entry.pendingNotice;
      await deps.save(state, now);
    }
  }
}
export async function escalate(state, id, cfg, deps, now) {
  let entry = state.items[id] = await readback(state.items[id], cfg, deps, now);
  supersedeRelated(state, entry, now);
  for (const action of decide(now, entry, cfg)) {
    if (!PENDING.has(entry.status)) break;
    try {
      if (action.type === 'transfer') {
        if (action.target === cfg.hostPC) {
          // The host never queues work to its own possibly stalled order poller.
          entry = state.items[id] = await readback(entry, cfg, deps, now);
          if (entry.status === 'sent_verified') { supersedeRelated(state, entry, now); break; }
          const rows = await readChat(entry.approval.chatID, { listMessages: deps.listMessages, maxPages: cfg.scan.maxPages, limit: cfg.scan.pageSize });
          const busy = rows.some(m => isAi(m, cfg) && !m.isDeleted && Date.parse(messageAt(m)) >= Date.parse(entry.approval.approvalAt)
            && Date.parse(now) - Date.parse(messageAt(m)) >= 0 && Date.parse(now) - Date.parse(messageAt(m)) < 15 * 60000
            && /送信中|送信します|送信に入りました|送っています/.test(messageText(m)));
          const code = entry.channel !== 'mail' ? 'UNSUPPORTED_CHANNEL' : entry.addressPending || !addresses(entry.to).length || !entry.addressEvidence
            ? 'ADDRESS_UNRESOLVED' : entry.lastReadbackError ? 'READBACK_MISSING' : busy ? 'FUWA_SENDING' : null;
          entry.escalations.push({ at: iso(now), step: entry.escalations.length + 1, target: cfg.hostPC, cause: action.cause, direct: true, attempted: !code });
          entry.executor = cfg.hostPC;
          await deps.save(state, now);
          deps.emit?.(`${iso(now)} transfer ${id} ${cfg.hostPC} direct`);
          if (code) {
            const reasons = { ADDRESS_UNRESOLVED: '送信先アドレスの根拠が未確認です', READBACK_MISSING: '送信実績を確認できません', FUWA_SENDING: 'ふわの送信中発言から15分以内です', UNSUPPORTED_CHANNEL: 'この実行口はメールのみ対応しています' };
            entry.handoffCode = ({ ADDRESS_UNRESOLVED: 'HANDOFF_ADDRESS', READBACK_MISSING: 'HANDOFF_READBACK', FUWA_SENDING: 'HANDOFF_BUSY', UNSUPPORTED_CHANNEL: 'HANDOFF_CHANNEL' })[code];
            entry.handoffReason = reasons[code];
            const outboxFile = `push-outbox/send-ledger-${entry.id}.md`;
            if (!entry.escalations.some(e => e.target === 'fuwa' && e.cause !== 'needs_full_text'
              && (!entry.addressResolvedAt || Date.parse(e.at) >= Date.parse(entry.addressResolvedAt)))) {
              await deps.write(outboxFile, buildFuwaOutbox(entry, now));
              entry.escalations.push({ at: iso(now), step: entry.escalations.length + 1, target: 'fuwa', cause: entry.handoffCode, outboxFile });
              entry.executor = 'fuwa';
            }
          } else {
            if (entry.status === 'blocked' && !entry.sendAttemptAt) state.items[id] = transition(entry, 'approved', 'ホストで承認を再照合して実行', now);
            await (deps.executeEntry || executeEntry)(state, id, cfg, { ...deps, deferLedgerPosts: true }, now);
          }
          entry = state.items[id];
          // Recompute notices after the execution (which may have sent or blocked).
          await escalate(state, id, cfg, { ...deps, deferLedgerPosts: true }, now);
          clearError(state, `${id}:${action.type}`);
          break;
        }
        let result = {};
        if (action.target === 'fuwa' || action.target === 'grobo') {
          const outboxFile = `push-outbox/send-ledger-${entry.id}${action.target === 'grobo' ? '-grobo' : ''}.md`;
          await deps.write(outboxFile, action.target === 'grobo' ? buildGroboOutbox(entry, now) : buildFuwaOutbox(entry, now)); result = { outboxFile };
        } else if (action.target) result = await deps.appendOrder(action.target, buildExecutorOrder(entry, action.target, now));
        entry.escalations.push({ at: iso(now), step: entry.escalations.length + 1, target: action.target, cause: action.cause, ...result });
        if (action.target) entry.executor = action.target;
        deps.emit?.(`${iso(now)} transfer ${id} ${action.target || 'ladder-exhausted'} ${action.cause}`);
      } else if (action.type === 'inbox') {
        entry = state.items[id] = await readback(entry, cfg, deps, now);
        reconcileSuperseded(state, now);
        entry = state.items[id];
        if (!PENDING.has(entry.status) || !decide(now, entry, cfg).some(candidate => candidate.type === 'inbox' && candidate.stage === action.stage)) {
          clearError(state, `${id}:${action.type}`);
          break;
        }
        const text = buildKimPost(entry, action.stage, now);
        await deps.addInbox({ id, stage: action.stage, text, dedupeKey: `${id}:${action.stage}` });
        entry.kimNotices.push({ at: iso(now), stage: action.stage, chatID: entry.approval.chatID, result: 'inbox', inbox: true });
      } else if (action.type === 'post') entry.pendingNotice = { stage: action.stage, at: iso(now) };
      entry.updatedAt = iso(now);
      await deps.save(state, now);
      clearError(state, `${id}:${action.type}`);
    } catch (error) { noteError(state, `${id}:${action.type}`, error, now); }
  }
  if (!deps.deferLedgerPosts) await flushNotices(state, cfg, deps, now);
}
export async function blockEntry(state, id, reason, code, cfg, deps, now) {
  const entry = state.items[id];
  if (!entry) throw Error('台帳IDがありません');
  if (!PENDING.has(entry.status)) throw Error('解消済みの台帳は変更できません');
  try {
    const rows = await readChat(entry.approval.chatID, { listMessages: deps.listMessages, maxPages: 1, limit: cfg.scan.pageSize });
    const latest = rows.filter(m => isKim(m, cfg) && Date.parse(messageAt(m)) <= Date.parse(now)).at(-1);
    if (latest && (!entry.lastKimAt || Date.parse(messageAt(latest)) > Date.parse(entry.lastKimAt))) entry.lastKimAt = messageAt(latest);
    clearError(state, `${id}:kim-activity`);
  } catch (error) { noteError(state, `${id}:kim-activity`, error, now); }
  state.items[id] = transition(entry, 'blocked', reason, now, { blockCode: code || 'SEND_ERROR', blockedAt: iso(now) });
  deps.emit?.(`${iso(now)} blocked ${id} ${code || 'SEND_ERROR'}`);
  // 止めた側のAIが送信まで担う手順（R-024の4〜8）のチケットを開く。失敗しても台帳の block は壊さない。
  try {
    const ticket = await deps.startTicket?.({
      key: entry.id, ledgerId: entry.id, draftId: entry.draftId || null,
      recipients: Array.isArray(entry.to) ? entry.to : (entry.to ? [entry.to] : []),
      owner: deps.by || entry.executor || cfg.hostPC,
      gate: 'send-ledger', codes: [code || 'SEND_ERROR'], reason, now,
    });
    if (ticket) deps.emit?.(`${iso(now)} ticket ${ticket.id}\n${nextStepsOutput(ticket)}`);
  } catch (error) { noteError(state, `ticket:${id}`, error, now); }
  try { await deps.save(state, now); clearError(state, 'mirror'); } catch (error) { noteError(state, 'mirror', error, now); }
  await escalate(state, id, cfg, deps, now);
  await deps.save(state, now);
  return state.items[id];
}
const failure = (code, text) => Object.assign(Error(text), { code });
export async function setAddress(state, id, input, cfg, deps, now) {
  const entry = state.items[id], to = addresses(input.to), cc = addresses(input.cc);
  if (!entry || !PENDING.has(entry.status) || entry.channel !== 'mail' || !input.by || !to.length) throw Error('未解消のメール台帳ID・--to・--byが必要です');
  if (entry.sendAttemptAt || entry.sent?.messageId) throw Error('送信試行済みの宛先は変更できません');
  const after = Date.parse(now) - 365 * 86400000, evidence = [];
  for (const address of [...new Set([...to, ...cc])]) {
    let found;
    for (const user of cfg.mailboxes) {
      let pageToken;
      for (let page = 0; page < cfg.scan.maxPages; page++) {
        const result = await deps.searchGmail({ user, query: `(from:${address} OR to:${address}) after:${Math.floor(after / 1000)}`, max: cfg.readbackMax, withBody: false, pageToken });
        const m = (result.messages || []).find(m => m.id && !m.labels?.includes('DRAFT') && mailAt(m) >= after && mailAt(m) <= Date.parse(now)
          && [...addresses(m.from), ...addresses(m.to)].includes(address));
        if (m) { found = { address, messageId: m.id, mailbox: user }; break; }
        pageToken = result.nextPageToken; if (!pageToken) break;
      }
      if (found) break;
    }
    if (!found) throw failure('ADDRESS_UNVERIFIED', `${address} の過去365日のやり取りを確認できません`);
    evidence.push(found);
  }
  state.items[id] = applyResolvedAddress(entry, { to, cc, ...(input.threadId !== undefined ? { threadId: input.threadId } : {}),
    addressEvidence: { method: 'history-365', by: input.by, at: iso(now), messages: evidence }, updatedAt: iso(now) }, now);
  await deps.save(state, now); return state.items[id];
}
// 実行中は state.lock を保持する。ふわや別プロセスから届いた保留も次の watch を待たずに適用する。
async function pendingHold(state, id, deps, now) {
  const latest = await deps.reloadEntry?.(id);
  if (['held', 'superseded'].includes(latest?.status)) return latest;
  for (const request of await deps.readInbox?.() || []) {
    if (request.input?.command !== 'hold' || state.inboxProcessed.includes(request.id)) continue;
    try {
      changeHold(state, request.input, now);
      state.inboxProcessed.push(request.id);
    } catch (error) { noteError(state, `inbox:${request.id}`, error, now); }
  }
  return state.items[id].status === 'held' ? state.items[id] : null;
}

async function blockHeldEntry(state, entry, latest, cfg, deps, now) {
  // 通知・振り替えは既存の blocked 経路で行い、保存時は必ず保留・差し替え状態を維持する。
  const id = entry.id, reason = latest.statusReason || '送信直前に保留または差し替えを確認しました';
  const working = { ...state, items: { ...state.items, [id]: entry } };
  const save = async (snapshot, at) => {
    const blocked = snapshot.items[id];
    state.items[id] = { ...blocked, ...latest, statusReason: reason, blockCode: 'HELD_FOR_CHANGE',
      escalations: blocked.escalations, kimNotices: blocked.kimNotices };
    await deps.save(state, at);
  };
  await blockEntry(working, id, reason, 'HELD_FOR_CHANGE', cfg, { ...deps, save }, now);
  return state.items[id];
}

export async function executeEntry(state, id, cfg, deps, now, { dryRun = false } = {}) {
  let entry = state.items[id];
  if (!entry) throw Error('台帳IDがありません');
  if (!PENDING.has(entry.status)) return entry;
  try {
    entry.executor = cfg.hostPC;
    entry.executionAttempts = [...(entry.executionAttempts || []), { at: iso(now), executor: cfg.hostPC }];
    if (entry.channel !== 'mail') throw failure('UNSUPPORTED_CHANNEL', 'この実行口はメールのみ対応しています');
    const verified = await verifyApproval(entry, cfg, deps, now);
    if (!verified.ok) throw failure(verified.blockCode || 'APPROVAL_UNVERIFIED', verified.reason);
    if (!cfg.mailboxes.includes(entry.from)) throw failure('SENDER_NOT_DELEGATED', '差出人が委任済みメールボックスではありません');
    if (entry.addressPending || !addresses(entry.to).length) throw failure('ADDRESS_UNRESOLVED', '送信先アドレスが未解決です');
    entry.approval = verified.approval;
    entry.statusReason = verified.reason;
    entry.lastKimAt = verified.lastKimAt || entry.lastKimAt;
    entry = state.items[id] = await readback(entry, cfg, deps, now);
    if (entry.status === 'sent_verified') { await deps.save(state, now); return entry; }
    if (entry.lastReadbackError) throw failure('READBACK_MISSING', entry.lastReadbackError.message);
    if (entry.sendAttemptAt || entry.sent?.messageId) throw failure('READBACK_MISSING', '送信受付が未確定のため再送せず、実績の読み戻しを継続します');
    if (entry.status !== 'approved') throw failure('APPROVAL_UNVERIFIED', 'approved 状態の承認だけ実行できます');
    await deps.checkRoute(entry);
    if (dryRun) return { ...entry, dryRun: true };
    if (!entry.draftId) {
      const draft = await deps.createDraft(entry);
      if (!draft?.id) throw failure('SEND_ERROR', '下書きIDがありません');
      entry.draftId = draft.id; await deps.save(state, now);
    }
    const draft = await deps.loadDraft(entry);
    if (normalizeBody(draft.body) !== normalizeBody(entry.bodyText) || !sameAddresses(draft.to, entry.to)
      || !sameAddresses(draft.cc, entry.cc) || addresses(draft.bcc).length || !sameAddresses(draft.from, entry.from)
      || draft.subject !== entry.subject || draft.hasAttachments) throw failure('BODY_MISMATCH', '下書き本文・宛先・差出人・件名・添付が承認範囲と一致しません');
    const gate = await deps.judge(entry, state);
    if (gate.decision !== 'pass') throw failure('GATE_BLOCKED', gate.reason || '送信ゲートで停止しました');
    const checkDispatch = async () => {
      let check, held;
      try {
        check = await recheckApproval(entry, cfg, deps, now);
        held = await pendingHold(state, id, deps, deps.clock?.() || now);
      } catch { throw failure('APPROVAL_UNVERIFIED', '送信直前に承認チャット・台帳・保留要求を確認できません'); }
      if (held) throw Object.assign(failure('HELD_FOR_CHANGE', '送信保留中です'), { held });
      if (check) throw failure(check, check === 'CHANGED_AFTER_APPROVAL' ? '承認後に取消・修正指示があります' : '送信直前に承認を確認できません');
    };
    await checkDispatch();
    const dispatchAt = deps.clock?.() || now;
    entry = state.items[id] = transition(entry, 'executing', '送信実行中', dispatchAt, { sendAttemptAt: iso(dispatchAt) });
    await deps.save(state, dispatchAt); // Durable reservation before any network send.
    // 予約保存後も Gmail の履歴・共有リンク照合に時間がかかる。POST 前に届いた変更も拾う。
    const sent = await deps.sendDraft(entry, draft, async () => {
      try { await checkDispatch(); }
      catch (error) {
        // このコールバック内だけは POST 未実行が確定している。通信エラー時の予約は解除しない。
        delete entry.sendAttemptAt;
        if (error.held) error.held = { ...error.held, sendAttemptAt: undefined };
        throw error;
      }
    });
    const acceptedAt = deps.clock?.() || now;
    entry = state.items[id] = transition(entry, 'sent_unverified', '送信受付済み・実績読み戻し中', acceptedAt,
      { sent: { messageId: sent.sentMessageId, mailbox: entry.from, at: iso(acceptedAt), method: 'gmail-draft' }, threadId: sent.threadId || entry.threadId });
    await deps.save(state, acceptedAt);
    for (let attempt = 0; attempt < 3; attempt++) {
      entry = state.items[id] = await readback(entry, cfg, deps, deps.clock?.() || now);
      if (entry.status === 'sent_verified' || entry.lastReadbackError || !deps.waitReadback) break;
      if (attempt < 2) await deps.waitReadback();
    }
    if (entry.status !== 'sent_verified') throw failure('READBACK_MISSING', '送信実績をまだ読み戻せません');
    await deps.save(state, deps.clock?.() || now); return entry;
  } catch (error) {
    if (error.held) return blockHeldEntry(state, entry, error.held, cfg, deps, deps.clock?.() || now);
    const code = error.findings?.some(f => f.code === 'DUP_SAME_ORG') ? 'DUP_SAME_ORG'
      : error.code || (['scope_not_delegated', 'forbidden_no_access'].includes(error.errorKind) ? 'SENDER_NOT_DELEGATED' : 'SEND_ERROR');
    return blockEntry(state, id, error.message, code, cfg, deps, deps.clock?.() || now);
  }
}
export async function watchOnce(state, cfg, deps, now) {
  deps = { ...deps, deferLedgerPosts: true };
  let requests = [];
  try { requests = await deps.readInbox(); clearError(state, 'inbox'); } catch (error) { noteError(state, 'inbox', error, now); }
  for (const request of requests) {
    if (state.inboxProcessed.includes(request.id)) continue;
    try {
      if (request.error) throw Error(request.error);
      if (request.input.command === 'set-address') await setAddress(state, request.input.id, request.input, cfg, deps, now);
      else if (['hold', 'release'].includes(request.input.command)) changeHold(state, request.input, now);
      else await registerApproval(state, { ...request.input, source: 'inbox' }, cfg, deps, now);
      state.inboxProcessed.push(request.id);
      clearError(state, `inbox:${request.id}`);
    }
    catch (error) { noteError(state, `inbox:${request.id}`, error, now); }
  }
  try { await autoIntake(state, cfg, deps, now); clearError(state, 'scan'); } catch (error) { noteError(state, 'scan', error, now); }
  for (const entry of itemsOf(state)) {
    if (!PENDING.has(entry.status) || entry.sendInstruction || !isInternalRecipient(entry, cfg)) continue;
    delete state.items[entry.id];
    deps.emit?.(`${iso(now)} intake-discard internal-recipient ${entry.toName || entry.to || ''}`);
  }
  const pendingIds = itemsOf(state).filter(e => PENDING.has(e.status)).map(e => e.id);
  for (const id of pendingIds) {
    const checkedAt = deps.clock?.() || now;
    const before = state.items[id];
    const resolved = await resolveAddress(before, cfg, deps, checkedAt);
    const checked = state.items[id] = await readback(resolved, cfg, deps, checkedAt);
    if (before.status !== checked.status) deps.emit?.(`${iso(checkedAt)} ${id} ${checked.status}`);
  }
  reconcileSuperseded(state, deps.clock?.() || now);
  for (const id of pendingIds) if (PENDING.has(state.items[id]?.status)) await escalate(state, id, cfg, deps, deps.clock?.() || now);
  await flushNotices(state, cfg, deps, deps.clock?.() || now);
  try { await deps.sweepTickets?.({ ledger: state, now }); } catch (error) { noteError(state, 'sweep', error, now); }
  await deps.save(state, now);
  return state;
}
export async function resolveEntry(state, id, status, evidence, by, cfg, deps, now) {
  const entry = state.items[id];
  if (!entry || !evidence || !by) throw Error('台帳ID・根拠messageId・--byが必要です');
  if (status === 'sent_verified') {
    const checked = await readback(entry, cfg, deps, now);
    if (checked.status !== status || checked.sent.messageId !== evidence) throw Error('指定した送信実績を読み戻せません');
    state.items[id] = checked;
  } else if (['superseded', 'withdrawn'].includes(status)) {
    const message = await getMessageById(entry.approval.chatID, evidence, { listMessages: deps.listMessages, maxPages: cfg.scan.maxPages });
    if (!message || message.isDeleted || !Number.isFinite(Date.parse(messageAt(message))) || Date.parse(messageAt(message)) > Date.parse(now)
      || Date.parse(messageAt(message)) < Date.parse(entry.approval.approvalAt)) throw Error('有効な根拠メッセージがありません');
    if (status === 'withdrawn' && (!isKim(message, cfg) || classifyKimReply(messageText(message)).kind !== 'REJECT')) throw Error('金さん本人の取消を確認できません');
    if (status === 'superseded' && !messageText(message).includes(entry.id) && !normalizeBody(messageText(message)).includes(normalizeBody(entry.bodyText))) throw Error('この送信を包含する根拠がありません');
    state.items[id] = transition(entry, status, `${by}: ${evidence}`, now, { evidence });
  } else throw Error('resolveの状態が不正です');
  await deps.save(state, now); return state.items[id];
}
export async function replay(fixture, cfg = loadConfig(), emit = console.log) {
  cfg = { ...cfg, ...fixture.config, scan: { ...cfg.scan, ...fixture.config?.scan } };
  const state = emptyLedger(), effects = [], files = new Map();
  let now, failSend = fixture.sendFailure, sentMessages = [];
  const deps = {
    emit, save: async () => {}, readInbox: async () => [], discoverChats: async () => fixture.chats,
    listMessages: async chatID => ({ items: fixture.messages.filter(m => m.chatID === chatID && Date.parse(messageAt(m)) <= Date.parse(now)), hasMore: false }),
    searchGmail: async ({ user }) => ({ user, messages: sentMessages.filter(m => !m.mailbox || m.mailbox === user) }),
    extract: async () => { throw Error('replay has no LLM response'); },
    checkRoute: async () => {}, createDraft: async () => ({ id: 'fixture-draft' }),
    loadDraft: async e => ({ body: e.bodyText, to: e.to, cc: e.cc, from: e.from, subject: e.subject }),
    judge: async () => failSend === 'GATE_BLOCKED' ? { decision: 'block', reason: 'fixture gate refused' } : { decision: 'pass' },
    sendDraft: async () => { throw Error('fixture send disabled'); },
    write: async (file, text) => { files.set(file, text); effects.push({ type: 'write', file, text, at: now }); },
    appendOrder: async (pc, block) => { effects.push({ type: 'order', pc, block, at: now }); return { orderId: block.match(/指示ID: (.+)/)[1] }; },
    addInbox: async item => { effects.push({ type: 'inbox', ...item, at: now }); },
    post: async item => { effects.push({ type: 'post', ...item, at: now }); return { ok: true, pendingMessageID: `mock-${effects.length}` }; },
  };
  for (const step of fixture.timeline) {
    now = step.at;
    sentMessages = (fixture.sentMessages || []).filter(m => Date.parse(m.at) <= Date.parse(now));
    if (step.action === 'execute') await executeEntry(state, step.id || itemsOf(state).find(e => e.status === 'approved')?.id, cfg, deps, now);
    else if (step.action === 'block') await blockEntry(state, step.id || itemsOf(state)[0]?.id, step.reason || 'fixture blocked', step.code || 'GATE_BLOCKED', cfg, deps, now);
    else await watchOnce(state, cfg, deps, now);
  }
  return { state, effects, files };
}
export async function fromOrder(state, text, cfg, deps, now, { dryRun = false, by } = {}) {
  const parsed = parseOrder(text);
  const result = entry => ({ ok: entry?.status === 'sent_verified' || dryRun && entry?.status === 'approved',
    id: entry?.id || parsed.id || null, status: entry?.status || 'invalid', reason: entry?.statusReason || '', dryRun });
  if (!parsed.ok) return { ...result(), ok: false, reason: parsed.reason };
  // 関数を直接使う試験・呼び出しでも dry-run の書込みを抑える。
  if (dryRun) {
    state = structuredClone(state);
    deps = { ...deps, save: async () => {}, write: async () => {}, appendOrder: async () => ({}),
      addInbox: async () => {}, post: async () => ({ ok: true, pendingMessageID: 'dry-run' }),
      executeEntry: (state, id, cfg, deps, now) => executeEntry(state, id, cfg, deps, now, { dryRun: true }) };
  }
  let entry = parsed.id ? state.items[parsed.id] : null;
  if (parsed.id && !entry) return { ...result(), ok: false, reason: '台帳IDがありません' };
  try {
    if (!parsed.id) {
      const input = { ...parsed.input, by, source: 'order' }, a = input.approval;
      let shown;
      try { shown = await getMessageById(a.chatID, a.shownMessageID, approvalReadOptions(cfg, deps, now)); }
      catch { /* registerApproval の承認検証で停止と振り替えを記録する。 */ }
      input.bodyText = extractBodyFromShown(shown?.text, input) || '';
      entry = await registerApproval(state, input, cfg, deps, now);
      if (!entry) return { ...result(), ok: false, reason: 'internal-recipient' };
      if (!entry.id) return result(entry);
      await deps.save(state, now);
    }
    if (entry.status === 'needs_full_text') entry = await blockEntry(state, entry.id, entry.statusReason, 'APPROVAL_UNVERIFIED', cfg, deps, now);
    else entry = await executeEntry(state, entry.id, cfg, deps, now, { dryRun });
    return result(entry);
  } catch (error) {
    if (entry && PENDING.has(entry.status)) {
      entry = await blockEntry(state, entry.id, error.message, 'APPROVAL_UNVERIFIED', cfg, deps, now);
      return result(entry);
    }
    return { ...result(entry), ok: false, reason: error.message };
  }
}

export const HELP = `send-ledger: 承認 → 送信 → 送信実績の読み戻し
  approve --chat <chatID> --approval-msg <id> --shown-msg <id> --channel <mail|line|messenger|beeper> --to <addr|name>
    (--body-file <file> | --body-from-shown) [--cc <addr>] [--subject <text>] [--from <addr>] [--thread-id <id>] [--draft-id <id>] [--case <name>] [--by <name>]
  request --file <json>
  set-address <id> --to <addrs> [--cc <addrs>] [--thread-id <id>] --by <名前>
  execute <id> [--dry-run]
  hold <id> --reason <理由> --by <名前>
  hold --domain <domain> --reason <理由> --by <名前>
  release <id> --by <名前>
  from-order --file <prompt.txt か order の節> [--dry-run] [--by <名前>]
  block <id> --reason <text> [--code <code>] [--by <name>]
  resolve <id> --status sent_verified|superseded|withdrawn --evidence <messageId> --by <name>
  watch [--once] [--dry-run] [--now <ISO>] [--replay <json>]
  status [--json]
  canary
環境: ORGIAST_HOME / SEND_LEDGER_HOME（ローカル台帳ディレクトリ）
watchは1回走査して終了。15分ごとの起動はregister-send-ledger-watch.ps1で設定。
replayは完全にオフライン。dry-runは状態保存・送信・外部書込みを行わない。`;
function parse(argv) {
  const values = new Set(['chat', 'approval-msg', 'shown-msg', 'channel', 'to', 'cc', 'subject', 'from', 'thread-id', 'draft-id', 'case', 'body-file', 'by', 'file', 'reason', 'domain', 'code', 'status', 'evidence', 'now', 'replay']);
  const flags = new Set(['help', 'body-from-shown', 'dry-run', 'once', 'json']);
  const a = { command: argv[0], id: !argv[1]?.startsWith('--') ? argv[1] : undefined };
  for (let i = 1 + (a.id ? 1 : 0); i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (flags.has(key)) a[key] = true;
    else if (values.has(key) && argv[i + 1] && !argv[i + 1].startsWith('--')) a[key] = argv[++i];
    else throw Error(`不明な引数: ${argv[i]}`);
  }
  return a;
}
export async function main(argv = process.argv.slice(2), injected) {
  try { return await runMain(argv, injected); }
  catch (error) {
    if (argv[0] !== 'from-order') throw error;
    console.log(JSON.stringify({ ok: false, id: null, status: 'invalid', reason: error.message, dryRun: argv.includes('--dry-run') }));
    return 1;
  }
}
async function runMain(argv, injected) {
  if (!argv.length || argv.includes('--help')) { console.log(HELP); return 0; }
  const a = parse(argv), cfg = injected?.config || loadConfig(), now = a.now || injected?.now || new Date().toISOString();
  let orderText;
  if (a.command === 'from-order') {
    try {
      if (!a.file) throw Error('必須行が不足しています: --file');
      orderText = fs.readFileSync(a.file, 'utf8');
      const parsed = parseOrder(orderText);
      if (!parsed.ok) throw Error(parsed.reason);
    } catch (error) {
      console.log(JSON.stringify({ ok: false, id: null, status: 'invalid', reason: error.message, dryRun: !!a['dry-run'] }));
      return 1;
    }
  }
  if (!Number.isFinite(Date.parse(now))) throw Error('日時が不正です');
  if (a.replay) { if (a.command !== 'watch') throw Error('--replayはwatch専用'); await replay(readJson(a.replay), cfg, injected?.emit || console.log); return 0; }
  const home = injected?.home || process.env.ORGIAST_HOME || os.homedir(), dir = ledgerDirectory({ home, env: injected?.env || process.env });
  if (a.command === 'status') { const state = loadLedger(dir); console.log(a.json ? JSON.stringify(state, null, 2) : renderStatus(state, now)); return 0; }
  const run = async () => {
    const state = loadLedger(dir);
    const deps = injected || await (await import('./lib/send-ledger-adapters.mjs')).liveDependencies({ home, dir, cfg, dryRun: !!a['dry-run'] });
    const io = a['dry-run'] ? { ...deps, save: async () => {}, write: async () => {}, appendOrder: async () => ({}),
      addInbox: async () => {}, post: async () => ({ ok: true, pendingMessageID: 'dry-run' }), request: async () => {},
      executeEntry: (state, id, cfg, deps, now) => executeEntry(state, id, cfg, deps, now, { dryRun: true }),
      extract: async () => { throw Error('dry-runではLLMを呼びません'); } } : deps;
    if (a.command === 'from-order') {
      const result = await fromOrder(state, orderText, cfg, { ...io, emit: () => {} }, now, { dryRun: !!a['dry-run'], by: a.by });
      console.log(JSON.stringify(result)); return result.ok ? 0 : 1;
    }
    if (a.command === 'canary') { console.log(JSON.stringify(await io.canary())); return 0; }
    if (a.command === 'request') { await io.request(readJson(a.file)); return 0; }
    if (a.command === 'watch') await watchOnce(state, cfg, io, now);
    else if (['hold', 'release'].includes(a.command)) changeHold(state, a, now);
    else if (a.command === 'set-address') await setAddress(state, a.id, { to: a.to, cc: a.cc, threadId: a['thread-id'], by: a.by }, cfg, io, now);
    else if (a.command === 'execute') await executeEntry(state, a.id, cfg, io, now, { dryRun: !!a['dry-run'] });
    else if (a.command === 'block') { if (!a.reason) throw Error('--reasonが必要です'); await blockEntry(state, a.id, a.reason, a.code, cfg, io, now); }
    else if (a.command === 'resolve') await resolveEntry(state, a.id, a.status, a.evidence, a.by, cfg, io, now);
    else if (a.command === 'approve') {
      if (!a.chat || !a['approval-msg'] || !a['shown-msg'] || !a.channel || !a.to || Boolean(a['body-file']) === Boolean(a['body-from-shown'])) throw Error('approveの必須引数が不足、または本文指定が重複しています');
      const input = { channel: a.channel, to: a.channel === 'mail' ? addresses(a.to) : a.to, cc: addresses(a.cc), subject: a.subject, from: a.from,
        toName: a.channel === 'mail' && !addresses(a.to).length ? a.to : undefined,
        threadId: a['thread-id'], draftId: a['draft-id'], caseName: a.case, by: a.by,
        approval: { chatID: a.chat, approvalMessageID: a['approval-msg'], shownMessageID: a['shown-msg'] } };
      const shown = await getMessageById(a.chat, a['shown-msg'], approvalReadOptions(cfg, io, now));
      input.bodyText = a['body-file'] ? fs.readFileSync(a['body-file'], 'utf8') : extractBodyFromShown(shown?.text, input) || '';
      const entry = await registerApproval(state, input, cfg, io, now);
      if (entry?.id) { await io.save(state, now); await escalate(state, entry.id, cfg, io, now); }
      console.log(JSON.stringify(entry || { discarded: true, reason: 'internal-recipient' }, null, 2));
    } else throw Error(`不明なコマンド: ${a.command}`);
    await io.save(state, now);
    return a.command === 'execute' && ['blocked', 'held', 'superseded'].includes(state.items[a.id]?.status) ? 1 : 0;
  };
  if (['request', 'canary'].includes(a.command) || a['dry-run']) return run();
  try { return await withLedgerLock(dir, run); }
  catch (error) {
    if (a.command !== 'hold' || error.code !== 'LEDGER_BUSY') throw error;
    changeHold(loadLedger(dir), a, now); // 要求を検証。ロック所有者の台帳は上書きしない。
    const deps = injected || await (await import('./lib/send-ledger-adapters.mjs')).liveDependencies({ home, dir, cfg });
    await deps.request({ command: 'hold', id: a.id, domain: a.domain, by: a.by, reason: a.reason });
    console.log('台帳更新中のため保留要求を受信箱に登録しました。送信前または次回の監視時に反映します。');
    return 0;
  }
}
if (isEntry(import.meta.url)) main().then(code => { process.exitCode = code; }).catch(e => { console.error(e.message); process.exitCode = 1; });
