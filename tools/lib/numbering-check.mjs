const FENCE_RE = /^\s*(`{3,}|~{4,})/;
const HEADING_RE = /^\s*(?:#{1,6}\s|【[^】]+】\s*$)/;
const HEADING_SKIP_RE = /^\s*#{1,6}\s/;
const PAREN_TOKEN_RE = /[（(](?:[1-9]|1\d|20)[）)]|[①-⑳]|(?:[1-9]|1\d|20)\)/gu;
const PREFIX_RE = /^(\s*(?:(?:[-*]\s+)|(?:\*{1,2})|(?:#{1,6}\s+))*)/u;

function finding(code, message, line) { return { code, message, line }; }
function maskedRanges(raw) {
  const ranges = [];
  for (const match of raw.matchAll(/`+[^`]*`+/gu)) ranges.push([match.index, match.index + match[0].length]);
  for (const match of raw.matchAll(/\[[^\]\r\n]*\]\([^\s)]+\)/gu)) ranges.push([match.index, match.index + match[0].length]);
  for (const match of raw.matchAll(/\([^()\r\n]*\)|（[^（）\r\n]*）/gu)) {
    if (!/^(?:\((?:[1-9]|1\d|20)\)|（(?:[1-9]|1\d|20)）)$/u.test(match[0])) ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}
function parenTokens(raw) {
  const ranges = maskedRanges(raw);
  return [...raw.matchAll(PAREN_TOKEN_RE)].filter(match => {
    const start = match.index;
    if (ranges.some(([from, to]) => start >= from && start < to)) return false;
    const previous = start > 0 ? raw[start - 1] : '';
    if (match[0].startsWith('(') && previous && /[\p{L}\p{N}_]/u.test(previous)) return false;
    if (/^\d+\)$/u.test(match[0]) && (previous === '/' || previous === '(' || /[A-Za-z0-9_]/u.test(previous))) return false;
    return true;
  }).map(match => ({ token: match[0], start: match.index, end: match.index + match[0].length }));
}
function parse(text) {
  const items = [];
  let group = 0, blankRun = 0, fence = null;
  for (const [index, raw] of String(text ?? '').split(/\r?\n/).entries()) {
    const line = index + 1;
    const fenceMatch = raw.match(FENCE_RE);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence || /^\s*>/.test(raw)) continue;
    if (!raw.trim()) { blankRun++; continue; }
    if (blankRun >= 2 || HEADING_RE.test(raw)) group++;
    blankRun = 0;
    if (HEADING_SKIP_RE.test(raw)) continue; // 見出し行は番号検査対象外
    for (const token of parenTokens(raw)) items.push({ type: 'paren', line, group, raw, ...token });
    const prefix = raw.match(PREFIX_RE)[1];
    const rest = raw.slice(prefix.length);
    const hasListMarker = /[-*]\s+$/.test(prefix);
    const branchMatch = rest.match(/^(\d{1,2})\s*[-－‐]\s*(\d{1,2})(?=\s|[.．:：、]|$)/u);
    const topMatch = branchMatch ? null : hasListMarker
      ? rest.match(/^(\d{1,2})(?:[.．、]|:(?!\d)|：(?!\d))/u)
      : rest.match(/^(\d{1,2})(?=[.．、]|:(?!\d)|：(?!\d)|\s+|$)/u);
    if (!branchMatch && !topMatch) continue;
    const top = Number((branchMatch || topMatch)[1]);
    const branch = branchMatch ? Number(branchMatch[2]) : null;
    const length = branchMatch ? branchMatch[0].length : topMatch[1].length;
    items.push({ type: 'number', line, group, raw, top, branch, start: prefix.length, end: prefix.length + length });
  }
  return items;
}

const MESSAGES = {
  NUM_NOT_FROM_ONE: '提示する項目だけで1から振り直す',
  NUM_GAP: '除外した項目の番号を欠番にしない',
  NUM_BRANCH_GAP: '枝番は1から連番にする',
  NUM_PAREN: '括弧付き数字ではなくハイフン枝番を使う',
};

export function checkNumbering(text, opts = {}) {
  const items = parse(text);
  const numbers = items.filter(item => item.type === 'number');
  const findings = items.filter(item => item.type === 'paren')
    .map(item => finding('NUM_PAREN', MESSAGES.NUM_PAREN, item.line));
  const groups = Map.groupBy ? Map.groupBy(numbers, item => item.group) : numbers.reduce((map, item) => map.set(item.group, [...(map.get(item.group) || []), item]), new Map());
  for (const rows of groups.values()) {
    const tops = [...new Set(rows.map(row => row.top))];
    if (tops[0] !== 1) findings.push(finding('NUM_NOT_FROM_ONE', MESSAGES.NUM_NOT_FROM_ONE, rows[0].line));
    const gapIndex = tops.findIndex((top, index) => index > 0 && top !== tops[index - 1] + 1);
    if (gapIndex >= 0) {
      const row = rows.find(row => row.top === tops[gapIndex]) || rows[0];
      findings.push(finding('NUM_GAP', MESSAGES.NUM_GAP, row.line));
    }
    for (const top of tops) {
      const branches = rows.filter(row => row.top === top && row.branch !== null);
      if (branches.length === 1) {
        const parentNum = branches[0].top;
        findings.push(finding('NUM_SINGLE_BRANCH', `単独項目に枝番。決める点が1つなら \`${parentNum}\` だけにする`, branches[0].line));
      }
      if (branches.length >= 2 && branches.some((row, index) => row.branch !== index + 1)) {
        const row = branches.find((row, index) => row.branch !== index + 1) || branches[0];
        findings.push(finding('NUM_BRANCH_GAP', MESSAGES.NUM_BRANCH_GAP, row.line));
      }
    }
  }
  findings.sort((a, b) => a.line - b.line || a.code.localeCompare(b.code));
  return { ok: findings.length === 0 || opts.mode === 'warn', applies: numbers.length + items.filter(x => x.type === 'paren').length >= 2, items, findings };
}

export function formatNumberingFindings(findings = []) {
  return ['番号チェック: 差し戻し', ...findings.map(row => `- ${row.code}（${row.line}行）: ${row.message}`), '直し方: 提示する項目だけを1から連番にし、複数の枝だけを `2-1`、`2-2` の形にしてください。'].join('\n');
}

export function renumberSuggestion(text) {
  const source = String(text ?? '');
  const items = parse(source).filter(item => item.type === 'number');
  const byGroup = items.reduce((map, item) => map.set(item.group, [...(map.get(item.group) || []), item]), new Map());
  const replacements = new Map();
  for (const rows of byGroup.values()) {
    const tops = [...new Set(rows.map(row => row.top))];
    const topMap = new Map(tops.map((top, index) => [top, index + 1]));
    for (const top of tops) {
      const branches = rows.filter(row => row.top === top && row.branch !== null);
      const branchMap = new Map(branches.map((row, index) => [row, index + 1]));
      for (const row of rows.filter(row => row.top === top)) {
        const nextTop = topMap.get(top);
        const token = row.branch === null || branches.length === 1 ? String(nextTop) : `${nextTop}-${branchMap.get(row)}`;
        replacements.set(row.line, { ...row, token });
      }
    }
  }
  const renumbered = source.split(/\r?\n/).map((line, index) => {
    const row = replacements.get(index + 1);
    return row ? line.slice(0, row.start) + row.token + line.slice(row.end) : line;
  }).join('\n');
  const lines = renumbered.split('\n');
  const parsed = parse(renumbered);
  const output = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const number = parsed.find(item => item.type === 'number' && item.line === index + 1);
    const inline = parsed.filter(item => item.type === 'paren' && item.line === index + 1 && (!number || item.start > number.end));
    const children = [];
    if (number && inline.length === 0) {
      for (let childIndex = index + 1; childIndex < lines.length; childIndex++) {
        const childTokens = parsed.filter(item => item.type === 'paren' && item.line === childIndex + 1);
        if (childTokens.length !== 1 || lines[childIndex].slice(0, childTokens[0].start).trim()) break;
        children.push({ line: lines[childIndex], item: childTokens[0] });
      }
    }
    const branches = inline.length ? inline.map(item => ({ line, item })) : children;
    if (!number || branches.length === 0) {
      output.push(line);
      continue;
    }
    const prefix = line.slice(0, number.start);
    const parent = line.slice(number.end, branches === children ? undefined : inline[0].start).trim().replace(/[：:]?\s*$/u, '');
    for (const [branchIndex, branch] of branches.entries()) {
      const next = branches[branchIndex + 1];
      const body = branch.line.slice(branch.item.end, next && next.line === branch.line ? next.item.start : undefined).trim();
      const token = branches.length === 1 ? String(number.top) : `${number.top}-${branchIndex + 1}`;
      output.push(`${prefix}${token} ${parent}${parent && body ? '：' : ''}${body}`);
    }
    if (children.length) index += children.length;
  }
  const suggested = output.join('\n');
  const suggestedLines = suggested.split('\n');
  const remaining = parse(suggested).filter(item => {
    if (item.type !== 'paren') return false;
    const prefix = item.raw.match(PREFIX_RE)[1];
    return item.start === prefix.length;
  });
  const remainingByGroup = remaining.reduce((map, item) => map.set(item.group, [...(map.get(item.group) || []), item]), new Map());
  const standaloneReplacements = new Map();
  for (const rows of remainingByGroup.values()) {
    for (const [index, row] of rows.entries()) standaloneReplacements.set(row.line, { ...row, token: String(index + 1) });
  }
  return suggestedLines.map((line, index) => {
    const row = standaloneReplacements.get(index + 1);
    return row ? line.slice(0, row.start) + row.token + ' ' + line.slice(row.end).trimStart() : line;
  }).join('\n');
}

const LITERAL_RE = /ご指示どおり|指示に従い|指示どおり|ルールに合わせ|に統一し|一律に/u;
const INTENT_RE = /\[INTENT-CHECK\]([\s\S]*?)\[\/INTENT-CHECK\]/i;
export function checkLiteralApplication(text) {
  const source = String(text ?? '');
  const numbering = checkNumbering(source);
  const match = source.match(INTENT_RE);
  const values = {};
  if (match) for (const line of match[1].split(/\r?\n/)) {
    const row = line.trim().match(/^(目的|適用条件|手間)[:：]\s*(.+)$/);
    if (row) values[row[1]] = row[2];
  }
  const applies = LITERAL_RE.test(source) || !numbering.ok;
  const findings = [];
  if (LITERAL_RE.test(source) && (!match || !values.目的 || !values.適用条件 || !/(減る|同じ|増える)/.test(values.手間 || ''))) {
    findings.push(finding('LITERAL_NO_INTENT', '字面適用の前に目的・適用条件・手間を [INTENT-CHECK] へ記録する', 1));
  }
  if (match && /増える/.test(values.手間 || '') && !/^\s*提案[:：]/m.test(match[1])) {
    findings.push(finding('LITERAL_MORE_EFFORT', '手間が増えるため、意図に沿った最小手間の提案を書く', 1));
  }
  if (!numbering.ok && !findings.some(row => row.code === 'LITERAL_MORE_EFFORT')) {
    const suggestion = renumberSuggestion(source).split(/\r?\n/).filter(Boolean).slice(0, 4).join('\n');
    findings.push(finding('LITERAL_MORE_EFFORT', `番号の字面適用で手間が増えています。最小手間の形（提案）:\n${suggestion}`, numbering.findings[0]?.line || 1));
  }
  return { ok: findings.length === 0, applies, findings };
}
