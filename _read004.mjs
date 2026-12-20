import { driveDeps } from './tools/order-pickup-watch.mjs';
const io = await driveDeps();
for (const f of ['order-004.md', 'order-pickup-ack-004.json', 'order-backlog-status.md']) {
  const r = await io.read(f);
  console.log(`\n===== ${f} (missing=${r.missing}) =====\n${(r.text ?? '').slice(-20000)}`);
}
