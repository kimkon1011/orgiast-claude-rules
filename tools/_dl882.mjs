import fs from 'node:fs';
import { listMessages, downloadAttachment } from './beeper-api.mjs';
const out = 'C:/Users/kimko/gb-reports/order-018-20261212-1742-018-inbound-gakkai-857785/att';
fs.mkdirSync(out, { recursive: true });
const r = await listMessages('!f3LBPCK5dYFbw69uDFm2:beeper.local', { limit: 40 });
const items = r.items || r.messages || r;
for (const m of items) {
  if (!m.attachments?.length) continue;
  if (!['2026-12-12T07:27:06.887Z','2026-12-12T07:27:03.719Z','2026-12-12T07:27:01.415Z','2026-12-12T09:44:40.677Z'].includes(m.timestamp)) continue;
  for (const a of m.attachments) {
    try {
      const buf = await downloadAttachment(a);
      const f = `${out}/${m.senderName}_${m.timestamp.replace(/[:.]/g,'-')}.jpg`;
      fs.writeFileSync(f, Buffer.from(buf));
      console.log('OK', f, Buffer.from(buf).length);
    } catch (e) { console.log('FAIL', m.timestamp, String(e).slice(0,160)); }
  }
}
