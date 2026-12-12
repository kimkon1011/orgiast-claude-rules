import { listMessages } from './beeper-api.mjs';
const r = await listMessages('!f3LBPCK5dYFbw69uDFm2:beeper.local', { limit: 40 });
const items = r.items || r.messages || r;
for (const m of items) {
  if (!m.attachments?.length) continue;
  for (const a of m.attachments) {
    console.log(JSON.stringify({ ts: m.timestamp, sender: m.senderName, fileName: a.fileName, mimeType: a.mimeType, type: a.type, srcURL: (a.srcURL||'').slice(0,120) }));
  }
}
