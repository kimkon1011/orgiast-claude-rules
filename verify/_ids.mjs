import { readFileSync } from 'node:fs';
const { normalizeToStandardBlocks, parseOrders } = await import('file://' + process.argv[2]);
const raw = readFileSync(process.argv[3], 'utf8');
const body = raw.replace(/^（この指示は[\s\S]*?）\n\n/, '');
const orders = parseOrders(normalizeToStandardBlocks(body));
for (const o of orders) console.log(o.id, o.body.length);
