import { classifyMessage, loadInternalSenders } from './send-parties.mjs';
import { inboundSenderId, isOwnMessage } from './newer-inbound.mjs';
import { isAiChatId } from './send-approval-gate.mjs';

export const replySourceId = item => String(item.draft?.basedOnMessageId || item.message || '').split('#')[0];

export async function beeperNewerOptions(item, chatID, messages, readChat, isAiChat = isAiChatId) {
  const sourceId = replySourceId(item);
  const source = sourceId && messages.find(m => String(m.id) === sourceId);
  const id = source && !isOwnMessage(source) ? inboundSenderId(source) : undefined;
  const aiChat = isAiChat(chatID);
  let type;
  try { type = (await readChat(chatID))?.type; } catch { /* 不明なら全員を対象にする */ }
  if (!type && !aiChat) return undefined;
  return { isGroup: type === 'group', addresseeIds: id == null ? [] : [id], aiChat };
}

// 整合性チェックの再取得でも bot と送信者 ID を保持する。
export async function beeperConsistencyHistory(target, readMessages) {
  const { items = [] } = await readMessages(target, { limit: 100 });
  const senders = loadInternalSenders();
  const cutoff = Date.now() - 30 * 86400000;
  const messages = items.filter(m => !m.timestamp || Date.parse(m.timestamp) >= cutoff).map(m =>
    classifyMessage({
      id: m.id, at: m.timestamp ?? m.at ?? m.ts, side: isOwnMessage(m) ? 'self' : 'external',
      sender: m.senderName, senderID: inboundSenderId(m), bot: m.bot === true,
      text: m.text, attachments: m.attachments || [],
    }, 'beeper', senders));
  return { target, messages };
}
