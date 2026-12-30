import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultInternalSendersFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'config', 'internal-senders.json');
export const normalize = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase();
export const addressOf = value => (String(value ?? '').match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] || String(value ?? '').match(/[^\s<>,]+@[^\s<>,]+/)?.[0] || '').toLowerCase();

function isInternalEmail(email, senders) {
  const address = normalize(addressOf(email) || email);
  if (!address) return false;
  return senders.emailAddresses.has(address) || senders.emailDomains.has(address.split('@')[1] || '');
}

export function loadInternalSenders(file = defaultInternalSendersFile) {
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    lineDisplayNames: new Set((config.lineDisplayNames || []).map(normalize)),
    discordUserIds: new Set((config.discordUserIds || []).map(String)),
    emailAddresses: new Set((config.emailAddresses || []).map(normalize)),
    emailDomains: new Set((config.emailDomains || []).map(normalize)),
    // 社内メンバーの Beeper 1対1（チャットID/表示名→社内メール）。lineDisplayNames には載せない。
    beeperInternalChats: (config.beeperInternalChats || []).map(row => ({
      chatId: String(row.chatId || row.chatID || '').trim(),
      name: normalize(row.name),
      email: normalize(addressOf(row.email) || row.email || ''),
    })).filter(row => row.chatId || row.name),
  };
}

export function matchBeeperInternalChat(raw, senders) {
  const chats = senders.beeperInternalChats || [];
  const rawTrim = String(raw ?? '').trim();
  if (!rawTrim) return null;
  const rawNorm = normalize(rawTrim);
  const match = chats.find(row => (row.chatId && row.chatId === rawTrim) || (row.name && row.name === rawNorm));
  if (!match) return null;
  // email 無しの登録は beeperInternalChats への登録自体が社内許可。email があるときだけ社内メールを要求する。
  if (match.email && !isInternalEmail(match.email, senders)) return null;
  return match;
}
export function classifyMessage(message, channel, config = loadInternalSenders()) {
  if (message.side === 'self') return { ...message, party: 'internal' };
  let internal = false;
  if (channel === 'line') internal = config.lineDisplayNames.has(normalize(message.sender));
  if (channel === 'discord') internal = Boolean(message.senderBot) || config.discordUserIds.has(String(message.senderId || ''));
  if (channel === 'gmail') {
    const address = addressOf(message.sender);
    internal = config.emailAddresses.has(address) || config.emailDomains.has(address.split('@')[1] || '');
  }
  return { ...message, party: internal ? 'internal' : 'external' };
}
