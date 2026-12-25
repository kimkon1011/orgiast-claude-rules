import { listMessages } from './beeper-api.mjs';
const r = await listMessages(process.argv[2], { limit: 40, direction: 'before' });
const items = r.items || r.messages || r;
for (const m of items) {
  console.log('---', m.timestamp, '|', m.senderName || m.senderID);
  console.log((m.text || '').slice(0, 1200));
}
