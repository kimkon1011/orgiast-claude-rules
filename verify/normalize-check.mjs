// normalize -> parse -> lane の通し確認。配置場所（worktree の verify/）から実行する。
//   node verify/normalize-check.mjs [実装パス] [入力パス]
// 既定は正本と実物スナップショット。018 派生を見るときは実装パスに order-poll-018.mjs を渡す。
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const impl = process.argv[2] || resolve(HERE, '../tools/order-poll-standard.mjs');
const input = process.argv[3]
  || 'C:/Users/kimko/gb-reports/order-018-20261212-1742-018-inbound-gakkai-d81adb/_order018-snapshot.md';

const { normalizeToStandardBlocks, parseOrders, chooseLane, validateLane } = await import(pathToFileURL(impl).href);
const raw = readFileSync(input, 'utf8');
const body = raw.replace(/^（この指示は[\s\S]*?）\n\n/, '');
const orders = parseOrders(normalizeToStandardBlocks(body));
let empty = 0;
for (const o of orders) {
  const lane = chooseLane(o);
  const err = validateLane(lane);
  const hasBody = o.body.split(/\r?\n/).some((l) => {
    const t = l.trim();
    return t !== '' && t !== '---' && !/^#{1,6}\s/.test(t) && !/^(?:指示ID|依頼ID)\s*[:：]/.test(t);
  });
  if (!hasBody) empty++;
  console.log(JSON.stringify({ id: o.id, kind: o.kind, bodyLen: o.body.length, hasBody, lane, err }));
}
console.log(`count=${orders.length}`);
console.log(`総指示ID数: ${orders.length} / 本文が落ちるID: ${empty}`);
