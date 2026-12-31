const MECHANISM_RE = new RegExp([
  '自動で(?:回|確認|出|通知|知らせ)', '時刻で(?:回|動|確認)', '定時',
  '毎(?:時|日|朝|晩)(?:確認|回)', '見張っ|見張り', 'タイマー',
  'プッシュ(?:します|が出ます|を付け)', '仕組み(?:で|が)', '段取りを組み',
  '同じ形で回し', '期限(?:より|の)前に(?:私|こちら)から', '逆算して',
].map((source) => `(?:${source})`).join('|'));

const NEGATIVE_RE = /(?:ない|無い|なかった|無かった|ていない|ていなかった|ません|ませんでした|未設置|未登録)/;
const DONE_RE = /(?:完了済み|完了|done|済み)/i;

function ignoredRanges(text) {
  const ranges = [];
  const quoteStack = [];
  let fenceStart = null;
  for (let i = 0; i < text.length; i += 1) {
    if (text.startsWith('```', i)) {
      if (fenceStart === null) fenceStart = i;
      else { ranges.push([fenceStart, i + 3]); fenceStart = null; }
      i += 2;
      continue;
    }
    if (fenceStart !== null) continue;
    if (text[i] === '「' || text[i] === '『') quoteStack.push({ char: text[i], start: i });
    if (text[i] === '」' || text[i] === '』') {
      const expected = text[i] === '」' ? '「' : '『';
      const index = quoteStack.map((item) => item.char).lastIndexOf(expected);
      if (index >= 0) { const [{ start }] = quoteStack.splice(index, 1); ranges.push([start, i + 1]); }
    }
  }
  if (fenceStart !== null) ranges.push([fenceStart, text.length]);
  let offset = 0;
  for (const line of text.split('\n')) {
    if (/^\s*>/.test(line)) ranges.push([offset, offset + line.length]);
    offset += line.length + 1;
  }
  return ranges;
}

function visibleText(text, ranges) {
  const chars = [...text];
  for (const [start, end] of ranges) for (let i = start; i < end; i += 1) if (chars[i] !== '\n') chars[i] = ' ';
  return chars.join('');
}

function sentenceRanges(text) {
  const ranges = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if ('。！？!?\n'.includes(text[i])) {
      if (text.slice(start, i + 1).trim()) ranges.push([start, i + 1]);
      start = i + 1;
    }
  }
  if (text.slice(start).trim()) ranges.push([start, text.length]);
  return ranges;
}

export function findMechanismClaims(text) {
  const source = String(text ?? '').replace(/\r/g, '');
  const visible = visibleText(source, ignoredRanges(source));
  const claims = [];
  for (const [start, end] of sentenceRanges(visible)) {
    const searchable = visible.slice(start, end).trim();
    const original = source.slice(start, end).trim();
    if (!MECHANISM_RE.test(searchable)) continue;
    if (/[?？]/.test(searchable) || NEGATIVE_RE.test(searchable)) continue;
    claims.push({ sentence: original, start, end });
  }
  return claims;
}

export function parseEntityTags(text) {
  const tags = [];
  const pattern = /【実体】(P-\d{8}-\d{4}-\d{2}|task:[^\s【】]+)/g;
  for (const match of String(text ?? '').matchAll(pattern)) tags.push({ tag: match[1], raw: match[0], pos: match.index });
  return tags;
}

function normalizeLedgerRows(ledgerRows) {
  if (!Array.isArray(ledgerRows)) return [];
  return ledgerRows.map((row) => {
    if (typeof row !== 'string') return row;
    const cells = row.trim().split('|').slice(1, -1).map((cell) => cell.trim());
    const deadline = Date.parse((cells[4] ?? '').replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/, '$1T$2:00+09:00'));
    return { promiseId: cells[0], deadline: Number.isNaN(deadline) ? null : deadline, deadlineRaw: cells[4] };
  });
}

function paragraphBounds(text, position) {
  const before = text.lastIndexOf('\n\n', position - 1);
  const start = before < 0 ? 0 : before + 2;
  const after = text.indexOf('\n\n', position);
  return [start, after < 0 ? text.length : after];
}

function tagsForClaim(text, claim) {
  const [start, end] = paragraphBounds(text, claim.start);
  let allowedEnd = end;
  if (end < text.length) {
    const nextLineStart = end + 2;
    const nextLineEnd = text.indexOf('\n', nextLineStart);
    allowedEnd = nextLineEnd < 0 ? text.length : nextLineEnd;
  }
  return parseEntityTags(text).filter(({ pos }) => pos >= start && pos < allowedEnd);
}

const FIX = '①その場で promise-intake で台帳に行を作り、【実体】P-… を付けて出す。②実体を作れないなら「今は仕組みはありません。○時までに付けます【実体】P-…」と書き直す。';

export function checkMechanismClaims(text, { ledgerRows = [], tasks = [], now = Date.now() } = {}) {
  const source = String(text ?? '').replace(/\r/g, '');
  const rows = normalizeLedgerRows(ledgerRows);
  const taskRows = Array.isArray(tasks) ? tasks : (tasks?.tasks ?? []);
  const findings = [];
  for (const claim of findMechanismClaims(source)) {
    const tags = tagsForClaim(source, claim);
    if (!tags.length) { findings.push({ sentence: claim.sentence, reason: 'no-tag', fix: FIX }); continue; }
    let valid = false;
    let failure = null;
    for (const { tag } of tags) {
      if (tag.startsWith('P-')) {
        const row = rows.find((item) => item?.promiseId === tag);
        if (!row) failure ??= { reason: 'unknown-id', fix: `${tag} は約束台帳にありません。${FIX}` };
        else if (row.completed || row.done || DONE_RE.test(String(row.status ?? ''))) failure ??= { reason: 'done', fix: `${tag} は完了済みです。有効な実体を新しく作ってください。` };
        else if (row.deadline != null && Number(row.deadline) <= Number(now)) failure ??= { reason: 'expired', fix: `${tag} の期限が過ぎています。有効な実体を新しく作ってください。` };
        else valid = true;
      } else {
        const wanted = tag.slice(5);
        const task = taskRows.find((item) => item === tag || item === wanted || item?.id === tag || item?.id === wanted || item?.name === wanted);
        if (task && !(task.done || task.completed || DONE_RE.test(String(task.status ?? '')))) valid = true;
        else failure ??= { reason: task ? 'done' : 'unknown-id', fix: `${tag} に対応する稼働中のタスクがありません。${FIX}` };
      }
    }
    if (!valid) findings.push({ sentence: claim.sentence, ...(failure ?? { reason: 'unknown-id', fix: FIX }) });
  }
  return { ok: findings.length === 0, findings };
}
