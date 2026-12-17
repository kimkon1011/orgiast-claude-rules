import { listMessages, getChat } from '../tools/beeper-api.mjs';
const chatID = '!FQKmw8Zaqq78prOFJfl5:beeper.local';
try {
  const chat = await getChat(chatID);
  console.log('CHAT:', JSON.stringify({ title: chat?.title, network: chat?.network }, null, 1));
} catch (e) { console.log('getChat err', e.message); }
const msgs = await listMessages(chatID, { limit: 60, direction: 'before' });
const items = msgs?.items || msgs || [];
for (const m of items) {
  console.log(`[${m.timestamp}] ${m.senderName || m.senderID} ${m.isSender?'(自分)':''}: ${(m.text||'').replace(/\n/g,' / ')}`);
}
