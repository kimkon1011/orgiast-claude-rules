import { driveDeps, parseOrderEntries, pickedEvidence } from './tools/order-pickup-watch.mjs';
import { safeOrderId } from './tools/order-pickup-ack.mjs';
const io = await driveDeps();
const now = Date.now();
const order = await io.read('order-004.md');
const latest = await io.read('latest-order-poll-004.md');
const summary = await io.read('summary-004.md');
const ack = JSON.parse((await io.read('order-pickup-ack-004.json')).text);
const summaryText = ((summary.text ?? '').match(/^##.*$/gm) ?? []).join('\n');
const completed = new Set(ack.done);
for (const k of [...ack.done, ...Object.keys(ack.doneAt ?? {})]) completed.add(k.replace(/-(?:(?:to\d{3}-)?r\d+|reissue)$/, ''));
const entries = parseOrderEntries(order.text)
  .filter(e => e.kind === 'task' && e.placedAt !== null && now - e.placedAt <= 168*3600e3)
  .filter(e => !/(?:-to\d{3})?-r\d+$/.test(e.id))
  .sort((a,b) => a.placedAt - b.placedAt);
const waiting = entries.filter(({id}) => !pickedEvidence({id, summaryText, latestText: latest.text, ack}) && !completed.has(id) && !completed.has(safeOrderId(id)));
console.log('WAITING', waiting.length);
for (const w of waiting) console.log('-', w.id, new Date(w.placedAt).toISOString(), 'picked=', ack.picked?.includes(w.id));
