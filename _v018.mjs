import { driveDeps } from './tools/order-pickup-watch.mjs';
const io = await driveDeps();
const r = await io.read('summary-018.md');
console.log('modified:', r.modifiedMs ? new Date(r.modifiedMs).toISOString() : 'n/a');
const t = r.text ?? '';
console.log('has-record:', t.includes('20261220-0900-004-order-exec-state-check-to018-r1'));
console.log('tail:', t.slice(-200));
