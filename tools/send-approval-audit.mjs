#!/usr/bin/env node
// 読み取り専用。送信関数を import しない。
import fs from 'node:fs';
import { listChats, listMessages } from './beeper-api.mjs';
import { isEntry } from './is-entry.mjs';
import { findApproval, isExternalChat, normalizeChannel, sameRecipient } from './lib/send-approval.mjs';
import { isInternalBeeperChat } from './lib/internal-senders.mjs';
import { approvalMessages, loadApprovalConfig, readConsumed, consumedFile } from './lib/send-approval-gate.mjs';
import { readRecords } from './send-claim-check.mjs';

export function auditSends({ chats, messages, approvalMessages: approvals, consumed = [], records = [], now = Date.now(), sinceMinutes = 30,
  config = loadApprovalConfig(), isInternal = isInternalBeeperChat }) {
  const end = new Date(now).getTime(), start = end - sinceMinutes * 60000;
  const usedLedger = new Set(), usedCards = new Set(), usedApprovals = new Set();
  const result = [];
  for (const chat of chats) {
    const chatID = chat.id || chat.chatID;
    if (config.approvalChatIDs.includes(chatID) || !isExternalChat({ ...chat, chatID }, { isInternal })) continue;
    const sent = messages.filter(m => m.chatID === chatID && m.isSender === true && m.type === 'TEXT'
      && Date.parse(m.at || m.timestamp) >= start && Date.parse(m.at || m.timestamp) <= end)
      .slice().sort((a, b) => Date.parse(a.at || a.timestamp) - Date.parse(b.at || b.timestamp));
    for (const message of sent) {
      const sentAt = message.at || message.timestamp, time = Date.parse(sentAt);
      const row = { recipient: chat.title || chatID, aliases: [], chatID, network: normalizeChannel(chat.network), path: 'beeper', sentAt,
        messageID: message.id, approval: 'none', approvalRef: null, delivered: 'unconfirmed', code: 'MANUAL_OR_UNKNOWN', reasons: [] };
      const ledger = consumed.filter(c => c.chatID === chatID && c.approvalId && !usedLedger.has(c) && !usedApprovals.has(c.approvalId)
        && Math.abs(Date.parse(c.at) - time) <= 120000).sort((a, b) => Math.abs(Date.parse(a.at) - time) - Math.abs(Date.parse(b.at) - time))[0];
      // カードはその送信時刻に結び付ける。近くのBeeper再送へ流用しない。
      const card = records.find(r => !usedCards.has(r) && (r.chatID === chatID || (!r.chatID && sameRecipient(r.recipient, chat.title)))
        && normalizeChannel(r.network) === normalizeChannel(chat.network) && Date.parse(r.sentAt) === time);
      if (card && ['approved', 'approved-edited'].includes(card.approval)) {
        usedCards.add(card); Object.assign(row, { path: card.path, approval: card.approval, approvalRef: card.approvalRef, delivered: card.delivered, code: 'APPROVED', reasons: ['この送信の承認カード記録に一致'] });
      } else if (ledger) {
        usedLedger.add(ledger); usedApprovals.add(ledger.approvalId);
        Object.assign(row, { approval: 'approved', approvalRef: ledger.approvalId, code: 'APPROVED', reasons: ['同じチャット・±2分の消費台帳に一致'] });
      } else {
        const approval = findApproval({ chatID, chatTitle: chat.title, channel: chat.network, body: message.text,
          approvalMessages: approvals, consumed: usedApprovals, now: time, ...config });
        if (approval.ok) {
          usedApprovals.add(approval.approvalId);
          Object.assign(row, { approval: 'approved', approvalRef: approval.approvalId, code: 'APPROVED', reasons: ['承認チャットの全文・承認に一致'] });
        } else {
          const fuwaReport = approvals.some(m => m.type === 'TEXT' && m.senderID?.startsWith(config.fuwaSenderPrefix)
            && Math.abs(Date.parse(m.at) - time) <= 15 * 60000 && sameRecipient(m.text, chat.title)
            && /送った|送りました|送信し|送り直し/.test(m.text));
          const apiSend = new Date(time).getUTCMilliseconds() !== 0;
          row.reasons = [approval.code, ...(apiSend ? ['API送信のミリ秒あり'] : fuwaReport ? ['前後15分にふわの送信報告あり'] : ['本人の手送信と区別できないため検出対象外'])];
          if (apiSend || fuwaReport) row.code = 'UNAPPROVED_SEND';
        }
      }
      result.push(row);
    }
  }
  return result;
}

async function pages(read, since) {
  const rows = [], cursors = new Set();
  let cursor;
  for (;;) {
    const response = await read(cursor);
    const items = Array.isArray(response) ? response : response?.items;
    if (!Array.isArray(items)) throw new Error('履歴の応答形式が不正です');
    rows.push(...items);
    if (!response.hasMore || (since && items.length && items.every(m => Date.parse(m.at || m.timestamp) < since))) return rows;
    cursor = response.oldestCursor;
    if (!cursor || cursors.has(cursor)) throw new Error('履歴の続きを取得できません');
    cursors.add(cursor);
  }
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const arg = key => { const i = argv.indexOf(key); return i < 0 ? undefined : argv[i + 1]; };
  const sinceMinutes = Number(arg('--since-minutes') || 30);
  if (!Number.isFinite(sinceMinutes) || sinceMinutes <= 0) throw new Error('--since-minutes は正の数で指定してください');
  const now = deps.now ?? Date.now(), config = deps.config || loadApprovalConfig();
  const readChats = deps.listChats || listChats, readMessages = deps.listMessages || listMessages;
  const chats = await pages(cursor => readChats({ limit: 100, cursor, direction: 'before' }));
  const approvals = [];
  for (const id of config.approvalChatIDs) approvals.push(...approvalMessages(await readMessages(id, { limit: config.approvalReadLimit }), id));
  const messages = [];
  for (const chat of chats) {
    const id = chat.id || chat.chatID;
    if (config.approvalChatIDs.includes(id) || !isExternalChat({ ...chat, chatID: id }, { isInternal: deps.isInternal || isInternalBeeperChat })) continue;
    messages.push(...(await pages(cursor => readMessages(id, { limit: 100, cursor, direction: 'before' }), now - sinceMinutes * 60000)).map(m => ({ ...m, chatID: id })));
  }
  const result = auditSends({ chats, messages, approvalMessages: approvals, consumed: readConsumed(deps.consumedPath || consumedFile()),
    records: arg('--records') ? readRecords(arg('--records')) : [], now, sinceMinutes, config, isInternal: deps.isInternal || isInternalBeeperChat });
  const text = result.map(row => argv.includes('--json') ? JSON.stringify(row)
    : [row.recipient, row.network, row.sentAt, row.code, row.reasons.join(' / ')].join('\t')).join('\n');
  if (arg('--out')) fs.writeFileSync(arg('--out'), text + '\n'); else (deps.output || console.log)(text);
  return result.some(row => row.code === 'UNAPPROVED_SEND') ? 3 : 0;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
