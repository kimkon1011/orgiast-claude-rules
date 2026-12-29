// order-parse.mjs — 指示ID抽出・正規化・分割の共通実装
// order-poll-standard.mjs と remedy-repeat-guard.mjs の循環を解消するため抽出した。

const ORDER_ID_SRC = String.raw`(20\d{6}-[A-Za-z0-9][A-Za-z0-9._-]*)`;
const KW_SRC = String.raw`(?:(?:追加|訂正|再発行|再|緊急|新規|常設)\s*)*(?:指示ID|依頼ID|指示|依頼|相談|ID)\s*\d*\s*[:：]?\s*`;
const HEADING_KW_RE = new RegExp(String.raw`^[ \t]*(?:【[^】\n]*】[ \t]*)?` + KW_SRC + ORDER_ID_SRC);
const HEADING_MD_RE = new RegExp(String.raw`^[ \t]*#{1,6}[ \t]*(?:【[^】\n]*】[ \t]*)?(?:` + KW_SRC + String.raw`)?` + ORDER_ID_SRC);
// After the ID only end-of-line, whitespace, or an opening bracket may follow (rejects body sentences
// such as "指示 20261210-2030-018-full-throttle（フル稼働）は取り消す。").
function boundaryOk(line, endIdx) {
  const rest = line.slice(endIdx).replace(/^\s+/, '');
  return rest === '' || /^[（(【\[「]/.test(rest);
}
const PLAIN_KW_RE = new RegExp(String.raw`^[ \t]*(?:【[^】\n]*】[ \t]*)?(?:指示ID|依頼ID)\s*[:：]\s*` + ORDER_ID_SRC);

export function headingOrderId(line) {
  const isMd = /^\s*#{1,6}\s/.test(line);
  // markdown headings: all notations incl. bare ID. Plain lines: only "指示ID: X" / "依頼ID: X" (colon required),
  // so body sentences like "指示 20261210-2030-018-full-throttle（フル稼働）は取り消す。" are not treated as new orders.
  const m = isMd ? line.match(HEADING_MD_RE) : line.match(PLAIN_KW_RE);
  if (!m) return null;
  if (!boundaryOk(line, m.index + m[0].length)) return null;
  return m[1];
}

export function normalizeToStandardBlocks(text) {
  const lines = text.split(/\r\n|\r|\n/);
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
        if (!/指示ID\s*[:：]\s*$/.test(before)) out.push('指示ID: ' + id);
      }
    }
    out.push(line);
  }
  return out.join('\n');
}

// orderファイルを --- または日付付きIDを含む見出しで分割する
export function parseOrders(text) {
  const blocks = text.split(/^---\s*$|(?=^#{1,3}[ \t]+[^\r\n]*20\d{6}-[A-Za-z0-9._-]+)/m).map(b => b.trim()).filter(Boolean);
  const orders = new Map();
  for (const block of blocks) {
    const heading = block.match(/^#{1,3}[ \t]+[^\r\n]*20\d{6}-[A-Za-z0-9._-]+[^\r\n]*/)?.[0];
    // 見出しが指示の境界なら、本文内の他IDへの言及より見出しを優先する。
    const source = heading || block;
    const m = source.match(/指示ID(?:[ \t]*[:：][ \t]*|[ \t]+)([A-Za-z0-9._-]+)/)
      || source.match(/(?:^|[ \t#])指示[ \t]+([A-Za-z0-9._-]+)/m)
      || source.match(/常設指示[ \t]+([A-Za-z0-9._-]+)/)
      || heading?.match(/(20\d{6}-[A-Za-z0-9._-]+)/)
      || block.match(/ID\s*[:：]\s*([A-Za-z0-9._-]+)/);
    if (!m) continue;
    const id = m[1];
    if (orders.has(id)) {
      orders.get(id).body += `\n\n${block}`;
      continue;
    }
    const kind = /kind\s*[:：]\s*routine/i.test(block) ? 'routine' : 'supervise';
    orders.set(id, { id, kind, body: block });
  }
  return [...orders.values()];
}