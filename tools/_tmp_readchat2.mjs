import { listMessages } from './beeper-api.mjs';
const r = await listMessages('!B7bchtTZr9wCb8n741gq:beeper.local', { limit: 40 });
const items = r.items || r.messages || (Array.isArray(r) ? r : []);
for (const m of items) {
  console.log('---', m.timestamp || m.sortKey, '|', m.senderName || m.senderID);
  console.log((m.text || m.content?.body || '').slice(0, 2000));
}
