import { createHash } from 'node:crypto';

const KEYS = new Set(['状態', '便', '宛先', '受取人', '受取可能', 'その先', '根拠', '発送予定', '到着見込み', '伝票', '変更']);
const REQUIRED = ['受取人', '受取可能', 'その先', '根拠'];
const isEmpty = value => {
  const normalized = String(value ?? '').normalize('NFKC').trim().toLowerCase();
  return normalized === '' || normalized === '?' || /^(?:未確認|不明|未定|なし|tbd)(?:$|[（(\s、。])/u.test(normalized);
};

export function parsePlanLine(text) {
  const line = String(text ?? '').split(/\r?\n/).find(value => value.trim().startsWith('【発送計画】'));
  if (!line) return null;
  const raw = line.trim();
  const plan = { extra: {} };
  for (const part of raw.slice('【発送計画】'.length).split('／')) {
    const equal = part.indexOf('=');
    if (equal < 0) continue;
    const key = part.slice(0, equal).trim();
    const value = part.slice(equal + 1).trim();
    if (KEYS.has(key)) plan[key] = value;
    else if (key) plan.extra[key] = value;
  }
  Object.defineProperty(plan, 'rawLine', { value: raw, enumerable: false });
  return plan;
}

export function checkPlan(plan) {
  const missing = [], problems = [];
  if (!plan || !['案', '確定', '発送済'].includes(plan.状態)) {
    problems.push('状態は案・確定・発送済のどれか');
    return { verdict: 'VIOLATION', missing, problems };
  }
  for (const key of REQUIRED) if (isEmpty(plan[key])) missing.push(key);
  if (plan.状態 === '案') {
    const result = { verdict: 'PENDING', missing, problems };
    if (!missing.length) result.next = '受取条件が揃っています。確定へ上げられます';
    return result;
  }
  if (missing.length) problems.push(`必須項目が空: ${missing.join('・')}`);
  if (!isEmpty(plan.根拠)) {
    if (!/(?:\d{1,2}[:：]\d{2}|\d{1,2}\/\d{1,2})/.test(plan.根拠)) problems.push('根拠に時刻が無い');
    const withoutDateTime = plan.根拠.replace(/\d{1,2}[:：]\d{2}|\d{1,2}\/\d{1,2}|\d{4}/g, '').replace(/[\s\p{P}\p{S}_]+/gu, '');
    if (!/[\p{L}]/u.test(withoutDateTime)) problems.push('根拠に確認者が無い');
  }
  if (plan.状態 === '発送済') {
    for (const key of ['伝票', '到着見込み']) {
      if (isEmpty(plan[key])) {
        missing.push(key);
        problems.push(`${key}が空`);
      }
    }
  }
  return { verdict: missing.length || problems.length ? 'VIOLATION' : 'OK', missing, problems };
}

export function watchSpec(plan, { row } = {}) {
  if (!plan || !['案', '確定', '発送済'].includes(plan.状態)) throw new Error('見張れる発送計画ではありません');
  const source = plan.rawLine || `【発送計画】${Object.entries(plan).filter(([key]) => key !== 'extra').map(([key, value]) => `${key}=${value}`).join('／')}`;
  const common = { sourceRow: row, planHash: createHash('sha256').update(source).digest('hex').slice(0, 12) };
  if (plan.状態 === '案') return { kind: 'receipt-confirmation', due: `${plan.発送予定 || '発送予定日'}の前日12:00`, ask: '受取人・受取可能・その先', ...common };
  if (plan.状態 === '確定') return { kind: 'ship', expect: '伝票番号の投稿', by: plan.発送予定, ...common };
  return { kind: 'arrival', at: plan.宛先, eta: plan.到着見込み, tracking: plan.伝票, confirmWith: plan.受取人, ...common };
}

const excerpt = text => Array.from(String(text ?? '').replace(/\s+/g, ' ').trim()).slice(0, 80).join('');

export function detectPremiseChange(messages, { since, selfSenders = [] } = {}) {
  const boundary = Date.parse(since);
  const hits = [];
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!Number.isFinite(Date.parse(message.at)) || Date.parse(message.at) <= boundary) continue;
    if (selfSenders.some(sender => sender && String(message.sender ?? '').includes(sender))) continue;
    const reasons = [];
    const text = String(message.text ?? '');
    if (/\d{4}-\d{4}-\d{4}|(?<!\d)\d{12}(?!\d)/.test(text)) reasons.push('伝票番号');
    if (Array.isArray(message.attachments) && message.attachments.length) reasons.push('添付（伝票写真の可能性）');
    for (const word of ['送り先', '宛先', '届け先', '実家', '持参', '変更', '伝票', '集荷', '発送しました', '出しました', '約束']) {
      if (text.includes(word)) reasons.push(word);
    }
    for (const reason of [...new Set(reasons)]) hits.push({ at: message.at, sender: message.sender, reason, excerpt: excerpt(text) });
  }
  return { changed: hits.length > 0, hits };
}

const normalizedHeader = value => String(value ?? '').replace(/[\s\u3000]+/g, '');
const hasTrackingNumber = value => /\d{10,}/.test(String(value ?? '').replace(/[-\s\u3000]+/g, ''));

export function parseItemRows(values) {
  if (!Array.isArray(values) || !Array.isArray(values[1])) return [];
  const wanted = ['NO', '注意事項', 'アイテム名', '発送時問い合わせ番号'];
  const indexes = Object.fromEntries(wanted.map(name => [name, values[1].findIndex(cell => normalizedHeader(cell).startsWith(name))]));
  return values.slice(2).flatMap((cells, offset) => {
    const note = indexes.注意事項 < 0 ? '' : String(cells[indexes.注意事項] ?? '');
    const tracking = indexes.発送時問い合わせ番号 < 0 ? '' : String(cells[indexes.発送時問い合わせ番号] ?? '').trim();
    const plan = parsePlanLine(note);
    if (!plan && !hasTrackingNumber(tracking)) return [];
    return [{ row: offset + 3, no: indexes.NO < 0 ? '' : cells[indexes.NO], itemName: indexes.アイテム名 < 0 ? '' : cells[indexes.アイテム名], note, tracking, plan, ...(plan ? {} : { untagged: true }) }];
  });
}
