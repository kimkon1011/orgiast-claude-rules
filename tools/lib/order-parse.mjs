// order-parse.mjs — 指示ID抽出・正規化・分割の共通実装
// order-poll-standard.mjs と remedy-repeat-guard.mjs の循環を解消するため抽出した。

const ORDER_ID_SRC = String.raw`(20\d{6}-[A-Za-z0-9][A-Za-z0-9._-]*)`;
const KW_SRC = String.raw`(?:(?:追加|訂正|再発行|再|緊急|新規|常設)\s*)*(?:指示ID|依頼ID|指示|依頼|相談|ID)\s*\d*\s*[:：]?\s*`;
const HEADING_MD_RE = new RegExp(String.raw`^[ \t]*#{1,6}[ \t]+(?:【[^】\n]*】[ \t]*)?(?:` +
  KW_SRC + String.raw`|(?:order|再送依頼|追いかけ指示|追加|訂正\d*|追補)\s*[:：]?\s*)?` + ORDER_ID_SRC, 'i');
const PLAIN_KW_RE = new RegExp(String.raw`^[ \t]*(?:【[^】\n]*】[ \t]*)?(?:指示ID|依頼ID)\s*[:：]\s*` + ORDER_ID_SRC);
const mention = /^\s*(?:の|へ|は|を|と|に|が|も|から)/;
const ignoredHeading = /^\s*#{1,6}\s+(?:【[^】]*】\s*)?(?:取消|取り消し|催促|開始確認の催促|補足|追記|【催促】|\[[^\]]+\]\s*催促)/;
const markdown = /^\s*#{1,6}\s/;

export function headingOrderId(line) {
  line = line.replace(/^\uFEFF/, '');
  const md = markdown.test(line);
  const match = (md ? HEADING_MD_RE : PLAIN_KW_RE).exec(line);
  if (!match) return null;
  const rest = line.slice(match[0].length);
  if (md ? mention.test(rest) || !/^(?:$|[\s（(【\[「：:｜|])/.test(rest)
         : !/^\s*(?:$|[（(【\[「])/.test(rest)) return null;
  return match[1];
}

function legacyId(block) {
  return /(?:指示ID|ID)\s*[:：]\s*([A-Za-z0-9._-]+)/.exec(block)?.[1] ?? null;
}

// 指示IDだけを読む旧ポーラーにも届くか。ID: へのフォールバックとは区別する。
export function hasOrderIdField(line, id) {
  return /指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/.exec(line)?.[1] === id;
}

function isReference(line) {
  const match = /20\d{6}-[A-Za-z0-9._-]+/.exec(line);
  return ignoredHeading.test(line) || (match && mention.test(line.slice(match.index + match[0].length)));
}

// 箇条書きは直前の非空行と対で判定する。見張りだけが旧通知も必要とする。
export function orderLines(text, { notices = false } = {}) {
  const rows = [];
  let last;
  for (const [lineIndex, line] of text.split(/\r\n|\r|\n/).entries()) {
    const isHeading = markdown.test(line);
    let id = headingOrderId(line);
    if (!id && notices && isHeading) {
      id = headingOrderId(line.replace(/^(\s*#{1,6}\s+)(追記|補足|復元)\s+/, '$1'));
    }
    if (!id && last?.isHeading && !isReference(last.line)) {
      const field = line.trim().replace(/^[-*]\s+/, '').replace(/^\*\*(.+)\*\*$/, '$1');
      if (field.startsWith('指示ID')) {
        id = headingOrderId(field);
        if (id && !last.id) last.id = id;
        // 見出しと異なる箇条書きは本文の引用。独立したID行は別に扱う。
        if (last.id !== id) id = null;
      }
    }
    // 旧来の短いID・ID: 行も、独立した宣言だけを対象にする。
    id ??= /^\s*(?:指示ID|ID)\s*[:：]\s*([A-Za-z0-9._-]+)\s*$/.exec(line)?.[1] ?? null;
    const row = { line, lineIndex, id, isHeading, previous: last?.line ?? '' };
    if (line.trim()) {
      if (last) last.next = line;
      last = row;
    }
    rows.push(row);
  }
  return rows;
}

export function normalizeToStandardBlocks(text) {
  const rows = orderLines(text);
  const out = [];
  let previousId;
  for (const { line, id, previous, next, isHeading } of rows) {
    if (id && previousId !== id) {
      if (previous.trim() !== '---') out.push('---');
      out.push(line);
      if (isHeading && !hasOrderIdField(line, id) && !hasOrderIdField(next, id)) {
        out.push('指示ID: ' + id);
      }
      if (!isHeading && legacyId(line) !== id) out.push('指示ID: ' + id);
    } else out.push(line);
    if (line.trim()) previousId = id;
  }
  return out.join('\n');
}

export function readOrders(text) {
  const legacy = new Set(text.split(/^---\s*$/m).map(legacyId));
  return parseOrders(normalizeToStandardBlocks(text), { normalized: true })
    .map(order => ({ ...order, legacyReadable: legacy.has(order.id) }));
}

export function findUnreadable(text) {
  const ids = new Set(readOrders(text).map(order => order.id));
  const result = [];
  for (const { line: heading, lineIndex, isHeading } of orderLines(text)) {
    if (!isHeading || isReference(heading)) continue;
    const match = /20\d{6}-[A-Za-z0-9._-]+/.exec(heading);
    if (!match || ids.has(match[0])) continue;
    result.push({ lineIndex, heading });
  }
  return result;
}

export function placedAtFromId(id) {
  const m = /^(20\d{2})(\d{2})(\d{2})-(\d{2})(\d{2})(?:-|$)/.exec(id);
  if (!m) return NaN;
  const [, y, month, d, h, minute] = m;
  const local = `${y}-${month}-${d}T${h}:${minute}`;
  const ms = Date.parse(local + ':00Z');
  // Date.parse が翌月・翌日に繰り上げる不正な日時も除外する。
  if (!Number.isFinite(ms) || !new Date(ms).toISOString().startsWith(local)) return NaN;
  return ms - 9 * 3600000;
}

// 起動・補修の期限判定では、時刻のない指示を当日23:59 JST発行とみなす。
export function launchTimeFromId(id) {
  const dateOnly = /^(20\d{6})-(?!\d{4}(?:-|$))[A-Za-z0-9._-]+$/.exec(id);
  return placedAtFromId(dateOnly ? `${dateOnly[1]}-2359` : id);
}

// orderファイルを --- または日付付きIDを含む見出しで分割する
export function parseOrders(text, { normalized = false } = {}) {
  // 正規化済みなら境界を再推測しない。旧判定は移行時の起動制限にも使う。
  const blocks = text.split(normalized ? /^---\s*$/m : /^---\s*$|(?=^#{1,3}[ \t]+[^\r\n]*20\d{6}-[A-Za-z0-9._-]+)/m).map(b => b.trim()).filter(Boolean);
  const orders = new Map();
  for (const block of blocks) {
    const heading = block.match(/^#{1,3}[ \t]+[^\r\n]*20\d{6}-[A-Za-z0-9._-]+[^\r\n]*/)?.[0];
    // 見出しが指示の境界なら、本文内の他IDへの言及より見出しを優先する。
    const source = heading || block;
    const id = normalized ? orderLines(block)[0].id : (source.match(/指示ID(?:[ \t]*[:：][ \t]*|[ \t]+)([A-Za-z0-9._-]+)/)
      || source.match(/(?:^|[ \t#])指示[ \t]+([A-Za-z0-9._-]+)/m)
      || source.match(/常設指示[ \t]+([A-Za-z0-9._-]+)/)
      || heading?.match(/(20\d{6}-[A-Za-z0-9._-]+)/)
      || block.match(/ID\s*[:：]\s*([A-Za-z0-9._-]+)/))?.[1];
    if (!id) continue;
    if (orders.has(id)) {
      orders.get(id).body += `\n\n${block}`;
      continue;
    }
    const kind = /kind\s*[:：]\s*routine/i.test(block) ? 'routine' : 'supervise';
    orders.set(id, { id, kind, body: block });
  }
  return [...orders.values()];
}
