import { driveDeps } from './tools/order-pickup-watch.mjs';
import fs from 'node:fs';
const io = await driveDeps();
for (const f of ['summary-004.md','order-004.md','latest-order-poll-004.md']) {
  const r = await io.read(f);
  fs.writeFileSync('C:/Users/kimko/gb-reports/_dl-'+f, r.text ?? '');
  console.log(f, (r.text??'').length);
}
