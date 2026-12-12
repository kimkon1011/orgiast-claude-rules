// 実物スナップショットの read-back 計測。
// 使い方: node verify/_probe.mjs <実装の絶対パス> <スナップショットの絶対パス>
// 「本文が落ちるID」= 実行側が実際に使う先頭ブロック（018 の main() は最初の該当ブロックで起動する）に
//   ---・ID行・見出し行しか無いID。全ブロック結合でも空なら完全欠落。
import { readFileSync } from 'node:fs';
const { normalizeToStandardBlocks, parseOrders } = await import('file://' + process.argv[2]);
const raw = readFileSync(process.argv[3], 'utf8');
const body = raw.replace(/^（この指示は[\s\S]*?）\n\n/, '');
const orders = parseOrders(normalizeToStandardBlocks(body));
const isNoise = (l) => {
  const t = l.trim();
  return t === '' || t === '---' || /^#{1,6}\s/.test(t) || /^(?:指示ID|依頼ID)\s*[:：]/.test(t);
};
const first = new Map();
const all = new Map();
for (const o of orders) {
  if (!first.has(o.id)) first.set(o.id, o.body);
  all.set(o.id, (all.get(o.id) || '') + '\n' + o.body);
}
const emptyFirst = [...first].filter(([, b]) => b.split(/\r?\n/).every(isNoise)).map(([id]) => id);
const emptyAll = [...all].filter(([, b]) => b.split(/\r?\n/).every(isNoise)).map(([id]) => id);
const dupes = [...all.keys()].filter((id) => orders.filter((o) => o.id === id).length > 1);
console.log(`総指示ID数: ${all.size} / 本文が落ちるID: ${emptyFirst.length}`);
if (emptyFirst.length) console.log('先頭ブロックが空のID: ' + emptyFirst.join(', '));
console.log(`全ブロック結合でも空のID: ${emptyAll.length}`);
console.log(`同一IDが2ブロック以上: ${dupes.length}` + (dupes.length ? ' -> ' + dupes.join(', ') : ''));
