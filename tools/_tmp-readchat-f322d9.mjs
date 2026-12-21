import { listMessages } from './beeper-api.mjs';
const chatID = '!B7bchtTZr9wCb8n741gq:beeper.local';
const r = await listMessages(chatID, { limit: 40, direction: 'before' });
const items = r.items || r.messages || r;
for (const m of items) {
  console.log('---');
  console.log(m.timestamp, '|', m.senderName || m.senderID);
  console.log((m.text || '').slice(0, 1500));
}
