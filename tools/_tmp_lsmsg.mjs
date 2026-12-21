import { listMessages } from './beeper-api.mjs';
const r = await listMessages('!B7bchtTZr9wCb8n741gq:beeper.local', { limit: 40 });
const items = r.items || r.messages || r;
for (const m of items) {
  const t = (m.text || m.textHeading || '').replace(/\s+/g,' ').slice(0,350);
  console.log(`[${m.timestamp}] ${m.senderName || m.senderID}: ${t}`);
}
