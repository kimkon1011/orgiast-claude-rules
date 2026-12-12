// normalize -> parse -> lane の通し確認。配置場所（worktree の verify/）から実行する。
//   node verify/normalize-check.mjs [実装パス] [入力パス]
// 既定は正本と実物スナップショット。018 派生を見るときは実装パスに order-poll-018.mjs を渡す。
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const impl = process.argv[2] || resolve(HERE, '../tools/order-poll-standard.mjs');
const input = process.argv[3]
  || 'C:/Users/kimko/gb-reports/order-018-20261212-1742-018-inbound-gakkai-d81adb/_order018-snapshot.md';

const { normalizeToStandardBlocks, parseOrders, chooseLane, validateLane } = await import(pathToFileURL(impl).href);
const raw = readFileSync(input, 'utf8');
const body = raw.replace(/^（この指示は[\s\S]*?）\n\n/, '');
const normalized = normalizeToStandardBlocks(body);
const orders = parseOrders(normalized);
const counts = new Map();
// parseOrders が同一IDを結合する実装でも、境界の重複を隠さず検出する。
for (const block of normalized.split(/^---\s*$/m)) {
  const id = block.match(/指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/)?.[1];
  if (id) counts.set(id, (counts.get(id) || 0) + 1);
}
const duplicates = [...counts].filter(([, count]) => count > 1).map(([id]) => id);
let empty = 0;
for (const o of orders) {
  const lane = chooseLane(o);
  const err = validateLane(lane);
  assert.equal(err, null, `lane: ${o.id}`);
  const hasBody = o.body.split(/\r?\n/).some((l) => {
    const t = l.trim();
    return t !== '' && t !== '---' && !/^#{1,6}\s/.test(t) && !/^(?:指示ID|依頼ID)\s*[:：]/.test(t);
  });
  if (!hasBody) empty++;
  console.log(JSON.stringify({ id: o.id, kind: o.kind, bodyLen: o.body.length, hasBody, lane, err }));
}
console.log(`count=${orders.length}`);
console.log(`総指示ID数: ${orders.length} / 本文が落ちるID: ${empty}`);
console.log(`同一IDが2ブロック以上: ${duplicates.length}`);
assert.deepEqual(duplicates, [], '同一IDの重複境界');
assert.equal(empty, 0, '本文が空の注文');
assert.equal(new Set(orders.map(o => o.id)).size, orders.length, 'parseOrders の重複ID');

// 実物中の inbound-router 注文について、項目の全行が最初のブロックに残ることを確認する。
const inboundHeaders = [...body.matchAll(/^## 指示 (20\d{6}-[^\s（(]*-inbound-[^\s（(]+)[^\n]*/gm)];
for (const header of inboundHeaders) {
  const start = header.index + header[0].length;
  const rest = body.slice(start);
  const end = rest.search(/^## (?:指示|追加指示|訂正指示|常設指示|20\d{6}-)/m);
  const sourceBody = end < 0 ? rest : rest.slice(0, end);
  const items = sourceBody.split(/\r?\n/).filter(line => /^- \[/.test(line));
  const order = orders.find(o => o.id === header[1]);
  assert.ok(order?.body.includes('### 項目'), `項目見出し欠落: ${header[1]}`);
  assert.ok(items.length > 0, `入力の項目行が空: ${header[1]}`);
  for (const item of items) assert.ok(order.body.includes(item), `項目行欠落: ${header[1]}`);
}
console.log(`inbound-router 本文・全項目保持: ${inboundHeaders.length}件`);
