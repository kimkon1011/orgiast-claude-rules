import { listMessages } from './tools/beeper-api.mjs';
const chatID = '!B7bchtTZr9wCb8n741gq:beeper.local';
const r = await listMessages(chatID, { limit: 30, direction: 'before' });
const items = r.items || r.messages || r;
console.log('count=', items.length);
for (const m of items) {
  console.log('---', m.timestamp, '|', m.senderName || m.senderID);
  console.log((m.text || '').slice(0, 1200));
  if (m.attachments?.length) console.log('[添付]', m.attachments.map(a=>a.fileName||a.type).join(','));
}
