import { listMessages } from './beeper-api.mjs';
const r = await listMessages('!f3LBPCK5dYFbw69uDFm2:beeper.local', { limit: 40 });
const items = r.items || r.messages || r;
for (const m of items) {
  const t = (m.text || m.textHeading || '').replace(/\s+/g, ' ').slice(0, 400);
  console.log(`[${m.timestamp || m.sortKey}] ${m.senderName || m.senderID}${m.isSender ? '(自社)' : ''}: ${t}${m.attachments?.length ? ` <添付${m.attachments.length}>` : ''}`);
}
