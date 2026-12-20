import { driveDeps } from './tools/order-pickup-watch.mjs';
const io = await driveDeps();
const u = await io.read('usage-004.md');
console.log('usage-004 modified:', u.modifiedMs ? new Date(u.modifiedMs).toISOString() : 'n/a');
console.log((u.text ?? '').slice(0, 800));
