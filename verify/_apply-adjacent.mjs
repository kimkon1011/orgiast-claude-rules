// normalizeToStandardBlocks を「直前の非空行が同一IDの見出し／ID行のときだけ境界を抑止する」
// 隣接判定へ置き換えるパッチ。正本と 018 派生の両方に同じ本文を当てる。
// 使い方: node verify/_apply-adjacent.mjs <対象ファイルの絶対パス> [...]
import { readFileSync, writeFileSync } from 'node:fs';

const NEXT = `export function normalizeToStandardBlocks(text) {
  const lines = text.split(/\\r\\n|\\r|\\n/);
  const out = [];
  for (const line of lines) {
    const id = headingOrderId(line);
    if (id) {
      // 直前の非空行が「そのIDの見出し／指示ID: 行」なら、境界も canonical 行も足さずに元行をそのまま流す。
      // 実害: inbound-router の出力（見出し行の直後に同一IDの平文「指示ID: X」行）で境界が二重にでき、
      // 2ブロック目に本文（種別・作業・### 項目）が分離して失われていた。
      // 隣接していない同一IDの再出現は従来どおり境界を作る（本文の取り違えを防ぐ）。
      let prevNonBlank;
      for (let i = out.length - 1; i >= 0; i--) { if (out[i].trim() !== '') { prevNonBlank = out[i]; break; } }
      const continuesSameOrder = prevNonBlank !== undefined && headingOrderId(prevNonBlank) === id;
      if (!continuesSameOrder) {
        if (prevNonBlank === undefined || prevNonBlank.trim() !== '---') out.push('---');
        // rewrite so parseOrders() (unchanged: "指示ID: X") finds the ID at the block start
        const before = line.slice(0, line.indexOf(id));
        if (!/指示ID\\s*[:：]\\s*$/.test(before)) out.push('指示ID: ' + id);
      }
    }
    out.push(line);
  }
  return out.join('\\n');
}
`;

for (const file of process.argv.slice(2)) {
  const src = readFileSync(file, 'utf8');
  const start = src.indexOf('export function normalizeToStandardBlocks(text) {');
  if (start < 0) throw new Error('normalizeToStandardBlocks が見つからない: ' + file);
  const retIdx = src.indexOf('return out.join', start);
  const end = src.indexOf('\n}\n', retIdx) + 3;
  if (retIdx < 0 || end < 3) throw new Error('関数の終端が見つからない: ' + file);
  const next = src.slice(0, start) + NEXT + src.slice(end);
  if (next.includes('lastOrderId')) throw new Error('lastOrderId が残っている: ' + file);
  writeFileSync(file, next, 'utf8');
  console.log('patched', file);
}
