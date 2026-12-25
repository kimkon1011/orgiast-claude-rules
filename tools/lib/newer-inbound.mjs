export function inboundSenderId(message) {
  return [message.senderID, message.senderId, message.authorId]
    .find(id => (typeof id === 'string' && id.trim()) || Number.isFinite(id));
}

export function isOwnMessage(m) {
  return m.isSender === true || m.side === 'self' || m.isSelf === true || m.direction === 'outbound';
}

// 受付票は時刻でなくメッセージ ID で新着を絞ってからこの判定を使う。
export function blocksInbound(message, { isGroup = false, addresseeIds = [], aiChat = false, ignoreSenderIds = [] }) {
  const id = inboundSenderId(message);
  // ID は文字列にそろえて比べる（数値と文字列の違いで、あて先の人の新着を見逃さないため）。
  const has = list => id != null && list.some(value => String(value) === String(id));
  if (aiChat === true || message.bot === true || has(ignoreSenderIds)) return false;
  return isGroup !== true || !addresseeIds.length || id == null || has(addresseeIds);
}

const time = value => typeof value === 'number' ? value : Date.parse(value);
const at = m => time(m.at ?? m.timestamp ?? m.ts);

export function inboundKind(message, since, options) {
  const start = time(since);
  const timestamp = at(message);
  if (isOwnMessage(message) || !Number.isFinite(start) || !Number.isFinite(timestamp) || timestamp <= start) return null;
  return blocksInbound(message, options) ? 'blocking' : 'others';
}

export function newerInbound({ messages, since, ...options }) {
  const result = { blocking: [], others: [] };
  const start = time(since);
  if (!Number.isFinite(start)) return result;
  for (const m of messages) {
    const kind = inboundKind(m, start, options);
    if (kind) result[kind].push({ ...m });
  }
  for (const list of Object.values(result)) list.sort((a, b) => at(a) - at(b));
  return result;
}
