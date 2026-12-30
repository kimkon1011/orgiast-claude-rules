import fs from 'node:fs';
import { isPurchaseApproval, checkPurchaseCompare } from './purchase-compare-check.mjs';

export const SPEC_VOCAB = JSON.parse(fs.readFileSync(new URL('../../config/spec-vocab.json', import.meta.url), 'utf8'));
const norm = value => String(value ?? '').normalize('NFKC').replace(/\*\*|__/g, '').trim();
const compact = value => norm(value).replace(/\s/g, '').toLowerCase();
const escapeRegex = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const amount = value => Number(norm(value).replace(/[,円\s]/g, ''));
const redo = /刷り直[しす]|再発注|買い直[しす]|やり直[しす]/u;
const decision = /選んで|判断|推奨|案/u;
const completed = /注文しました|確定しました|送信済み|決済は完了|発注そのものは完了/u;
const authOnly = /本人認証/u;
const repush = /再掲|承認待ちのプッシュ/u;
const reference = /(?:beeper|gmail|doc|drive|file):[^\s「」（）]+/u;
export const validOrigin = origin => /^(?:原指示|判断待ち|代替:[\w-]+|決定記録:(?:beeper|gmail|doc|drive|gb-reports):\S+)$/u.test(norm(origin));

function lexical(text, groups) {
  const candidates = Object.entries(groups).flatMap(([canonical, words]) => words.map(word => ({ canonical, word })));
  candidates.sort((a, b) => b.word.length - a.word.length);
  for (const { canonical, word } of candidates) {
    const index = norm(text).toLowerCase().indexOf(word.toLowerCase());
    if (index >= 0) return { value: word, canonical, raw: norm(text).slice(index, index + word.length) };
  }
  return null;
}

export function extractOriginalSpec(text, vocab = SPEC_VOCAB, options = {}) {
  const item = options.item ?? vocab.item;
  const raw = String(text ?? '').split(/\r?\n/).filter(line => !/^\s*<!--/u.test(line) && (!item || line.includes(item))).join('\n').trim();
  const source = norm(raw), attrs = {};
  for (const attr of ['用紙', '面', '色']) {
    const found = lexical(source, vocab[attr] || SPEC_VOCAB[attr]);
    if (found) attrs[attr] = found;
  }
  const size = source.match(new RegExp(`(?<![a-z0-9])(?:${(vocab.サイズ || SPEC_VOCAB.サイズ).map(escapeRegex).join('|')})(?![0-9])`, 'iu'))?.[0];
  if (size) attrs.サイズ = { value: size.toUpperCase(), canonical: size.toUpperCase(), raw: size };
  for (const attr of ['用紙厚', '数量', '納期', '種類']) {
    const value = source.match(new RegExp(vocab[attr] || SPEC_VOCAB[attr], 'iu'))?.[0];
    if (value) attrs[attr] = { value, canonical: compact(value).replaceAll(',', ''), raw: value };
  }
  const destination = source.match(/(?:届け先|納品先|配送先)\s*[:：]\s*([^、。\n]+)/u)?.[1]
    || (vocab.届け先 || SPEC_VOCAB.届け先).find(word => source.includes(word));
  if (destination) attrs.届け先 = { value: destination, canonical: destination, raw: destination };
  const names = source.match(/(?:種類|デザイン)(?:名)?\s*[:：]\s*([^、。\n]+)/u)?.[1]
    || source.match(/[（(]([^）)\n]+[／/][^）)\n]+)[）)]/u)?.[1]
    || source.match(/ブル[／/]ケイ/u)?.[0];
  if (names) {
    const value = [attrs.種類?.value, names].filter(Boolean).join('（') + (attrs.種類 ? '）' : '');
    attrs.種類 = { value, canonical: compact(value), raw: value };
  }
  return { attrs, raw };
}

function due(value) {
  const text = compact(value);
  const match = text.match(/(?:(\d{1,2})[月/])?(\d{1,2})日?(午前中|午前|午後|\d{1,2}:\d{2}|\d{1,2}時(?:半|\d{1,2}分)?|時間指定)?/u);
  return match && { month: match[1] && Number(match[1]), day: Number(match[2]), time: (match[3] || '').replace('午前中', '午前') };
}

export function sameSpec(attr, expected, actual, vocab = SPEC_VOCAB) {
  const a = typeof expected === 'object' ? expected.value : expected;
  if (['用紙', '面', '色'].includes(attr)) {
    const left = lexical(a, vocab[attr]), right = lexical(actual, vocab[attr]);
    return Boolean(left && right && left.canonical === right.canonical);
  }
  if (attr === '納期') {
    const left = due(a), right = due(actual);
    return Boolean(left && right && left.day === right.day && (!left.month || left.month === right.month) && (!left.time || left.time === right.time));
  }
  if (attr === '届け先') return Boolean(compact(a) && compact(actual) && (compact(a).includes(compact(actual)) || compact(actual).includes(compact(a))));
  if (['数量', 'サイズ', '用紙厚'].includes(attr)) {
    const left = extractOriginalSpec(a, vocab).attrs[attr], right = extractOriginalSpec(actual, vocab).attrs[attr];
    return Boolean(left && right && left.canonical === right.canonical);
  }
  return compact(a) === compact(actual);
}

function sections(text) {
  const result = {};
  let current = '';
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const heading = norm(line).match(/^【([^】]+)】(.*)$/u);
    if (heading) { current = heading[1]; result[current] = heading[2]; }
    else if (current) result[current] += `\n${line}`;
  }
  return result;
}
function header(value) {
  const text = norm(value);
  if (/^(項目|属性|品目|仕様項目)$/u.test(text)) return 'attr';
  if (/^(値|注文値|仕様|注文仕様)$/u.test(text)) return 'value';
  if (/由来|出典|出所/u.test(text)) return 'origin';
  if (/根拠|証拠|理由/u.test(text)) return 'evidence';
  if (/^(ID|制約ID)$/iu.test(text)) return 'id';
  if (/内容|制約内容/u.test(text)) return 'text';
  if (/業者|会社|ベンダー|販売元|発注先/u.test(text)) return 'vendor';
  if (/上限|予算/u.test(text)) return 'cap';
  if (/締切|締め切り|期限/u.test(text)) return 'deadline';
  return null;
}
function table(block, required, errors) {
  let mapping;
  const rows = [];
  for (const line of String(block || '').split('\n').filter(line => /^\s*\|/u.test(line))) {
    const values = line.replace(/^\s*\||\|\s*$/g, '').split('|').map(norm);
    if (values.every(value => /^:?-{3,}:?$/u.test(value))) continue;
    const keys = values.map(header);
    if (required.every(key => keys.includes(key))) { mapping = keys; continue; }
    if (mapping) rows.push(Object.fromEntries(mapping.flatMap((key, index) => key ? [[key, values[index] || '']] : [])));
    else errors.push('表の見出しが不足しています');
  }
  return rows;
}

export function parseSpecBlock(text) {
  const blocks = sections(text), errors = [], conditions = {};
  for (const part of (blocks.条件 || '').split(/\n|[／/]\s*(?=(?:業者|会社|ベンダー|販売元|発注先|上限|予算|締切|締め切り|期限|着日|納期)\s*[:：])/u)) {
    const pair = norm(part).match(/^([^:：]+)[:：]\s*(.*)$/u);
    if (!pair) continue;
    const key = header(pair[1]) || (/着日|納期/u.test(pair[1]) ? 'arrival' : null);
    if (key) conditions[key] = key === 'cap' ? amount(pair[2]) : pair[2];
  }
  const items = table(blocks.注文仕様, ['attr', 'value', 'origin', 'evidence'], errors);
  const constraints = table(blocks.制約, ['id', 'text', 'vendor', 'cap', 'deadline'], errors).map(row => ({ ...row, cap: row.cap ? amount(row.cap) : null }));
  if (new Set(items.map(row => row.attr)).size !== items.length || items.some(row => !row.attr)) errors.push('注文仕様の項目が空または重複しています');
  if (new Set(constraints.map(row => row.id)).size !== constraints.length) errors.push('制約IDが重複しています');
  const diffs = (blocks['元の指示との差分'] || '').split('\n').map(line => norm(line).match(/^[-*]?\s*([^:：]+)[:：]\s*(.+?)\s*(?:→|->)\s*(.+?)\s*[（(]([^）)]*)[）)]\s*$/u))
    .filter(Boolean).map(match => ({ attr: match[1].trim(), from: match[2], to: match[3], reason: match[4].trim() }));
  const originalBlock = blocks.元の指示 || '';
  const originalRef = { ref: originalBlock.match(reference)?.[0] || '', quote: originalBlock.match(/「([^」]+)」|"([^"]+)"/u)?.slice(1).find(Boolean) || '' };
  return { conditions, items, constraints, diffs, originalRef, errors };
}

function specKinds(text, vocab = SPEC_VOCAB) {
  const source = norm(text);
  const kinds = ['用紙', '面', '色'].filter(attr => lexical(source, vocab[attr] || SPEC_VOCAB[attr]));
  const sizes = vocab.サイズ || SPEC_VOCAB.サイズ;
  if (source.match(new RegExp(`(?<![a-z0-9])(?:${sizes.map(escapeRegex).join('|')})(?![0-9])`, 'iu'))) kinds.push('サイズ');
  if (/部数|印刷|刷り|用紙|仕様|入稿/u.test(source) && /[0-9０-９][0-9０-９,，]*\s*(?:枚|部)/u.test(source)) kinds.push('印刷数量');
  return new Set(kinds);
}

export function isOrderSpecTarget(text, { strictAsk = true, vocab = SPEC_VOCAB } = {}) {
  const source = norm(text);
  const sender = source.match(/^<!--[^\n]*\bsender=([^\s>]+)[^\n]*-->/u)?.[1];
  if (sender && !['ふわ', 'fuwa', 'assistant', 'ai', 'agent'].includes(sender.toLowerCase())) return false;
  if (/【注文仕様】/u.test(source)) return true;
  if (repush.test(source)) return false;
  const sourceHasSpecs = specKinds(source, vocab).size >= 2;
  const actionable = source.split(/\n\s*\n/u).filter(paragraph => {
    if (completed.test(paragraph) && !decision.test(paragraph)) return false;
    if (authOnly.test(paragraph) && !decision.test(paragraph) && !sourceHasSpecs) return false;
    return true;
  }).join('\n\n');
  return isPurchaseApproval(actionable, { strictAsk }) && specKinds(actionable, vocab).size >= 2;
}

export function constraintStale(constraint, conditions, now = new Date()) {
  const time = deadlineTime(constraint.deadline, now);
  const expired = constraint.deadline && (!Number.isFinite(time) || time <= new Date(now).getTime());
  return Boolean((constraint.vendor && compact(constraint.vendor) !== compact(conditions.vendor))
    || (constraint.cap !== null && constraint.cap !== undefined && Number(constraint.cap) !== Number(conditions.cap))
    || (constraint.deadline && conditions.deadline && deadlineTime(constraint.deadline, now) !== deadlineTime(conditions.deadline, now)) || expired);
}
export function deadlineTime(value, now = new Date()) {
  if (!value) return NaN;
  if (/^\d{4}-/u.test(value)) return Date.parse(value);
  const match = norm(value).match(/^(\d{1,2})[月/](\d{1,2})日?\s+(\d{1,2}):(\d{2})$/u);
  return match ? Date.parse(`${new Date(now).getUTCFullYear()}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}T${match[3].padStart(2, '0')}:${match[4]}:00+09:00`) : NaN;
}

function failureCost(text, add) {
  if (!redo.test(text) || !decision.test(text)) return;
  const extra = text.match(/追加(?:で|費用(?:は|が)?|料金(?:は|が)?)?\s*([\d,]+)円/u);
  if (!extra) return;
  const cost = amount(extra[1]);
  const before = text.slice(0, extra.index);
  const wasted = text.match(/(?:無駄になる|無駄|廃棄|支払済み|既払)(?:分|額|費用)?(?:は|の)?\s*([\d,]+)円/u)
    || [...before.matchAll(/(?:合計|総額|計)\s*([\d,]+)円/gu)].at(-1);
  const loss = wasted ? amount(wasted[1]) : null;
  const totals = [...text.matchAll(/(?:合計|総額|計)\s*([\d,]+)円/gu)];
  const valid = totals.some(match => loss !== null ? amount(match[1]) === loss + cost : match.index > extra.index && amount(match[1]) > cost);
  if (!valid) add('SPEC_FAIL_COST', loss !== null ? `合計${(loss + cost).toLocaleString('ja-JP')}円（無駄になる${loss.toLocaleString('ja-JP')}円＋刷り直し${cost.toLocaleString('ja-JP')}円）を書いてください` : '無駄になる額とやり直しの額を調べ、両方を足した合計を円で書いてください', '費用');
}

export function checkOrderSpec(text, { original, vocab = SPEC_VOCAB, ledger, now = new Date(), strictAsk = false } = {}) {
  const findings = [];
  const add = (code, message, item = '注文') => findings.push({ code, severity: 'reject', message: message.replace(/\s*\n\s*/g, ' '), item });
  const applies = isOrderSpecTarget(text, { strictAsk: true, vocab });
  const costApplies = redo.test(norm(text)) && decision.test(norm(text)) && /追加[^\n。]*\d[\d,]*円/u.test(norm(text));
  if (!applies && !costApplies) return { ok: true, findings, applies: false };
  if (!applies) {
    failureCost(norm(text), add);
    return { ok: !findings.length, findings, applies: true };
  }
  const parsed = parseSpecBlock(text);
  failureCost(norm(text), add);
  if (!/【注文仕様】/u.test(text) || !parsed.items.length || parsed.errors.length) add('SPEC_TABLE_MISSING', 'node tools/order-spec.mjs --render --key <key> の出力を貼ってください');
  if (!parsed.originalRef.ref || !parsed.originalRef.quote) add('SPEC_ORIGINAL_MISSING', '【元の指示】に beeper:/gmail:/doc:/drive:/file: の場所と「原文の引用」を書いてください');
  const source = original || ledger?.original || extractOriginalSpec(parsed.originalRef.quote, vocab);
  const attrs = typeof source === 'string' ? extractOriginalSpec(source, vocab).attrs : source.attrs || extractOriginalSpec(source.quote, vocab).attrs;
  for (const attr of Object.keys(attrs)) if (!parsed.items.some(row => row.attr === attr)) add('SPEC_TABLE_MISSING', `${attr}が注文仕様表にありません。元の指示の全項目を --render の表へ戻してください`, attr);
  for (const row of parsed.items) {
    const expected = attrs[row.attr];
    const equal = expected && sameSpec(row.attr, expected, row.value, vocab);
    if (row.origin === '判断待ち') add('SPEC_PENDING', '判断待ちの項目が残る注文は承認に出さない。先に判断を1点だけ聞くか、元の指示の値で進めてください', row.attr);
    else if (!validOrigin(row.origin) || !row.value) add('SPEC_ORIGIN_INVALID', '値と由来を埋め、原指示／場所つき決定記録／制約IDつき代替／判断待ちのいずれかを使ってください', row.attr);
    if (row.origin === '原指示' && !equal) add('SPEC_ORIGIN_MISMATCH', `${row.attr}=${row.value} は元の指示${expected ? `（${expected.value}）` : 'に無い値'}です。同値の値に戻すか、場所つきの決定記録を書いてください`, row.attr);
    if (row.origin.startsWith('代替:')) {
      const id = row.origin.slice(3), constraint = parsed.constraints.find(entry => entry.id === id);
      if (!constraint) add('SPEC_SUBSTITUTE_NO_CONSTRAINT', `制約${id}を【制約】に記載してください`, row.attr);
      else if (constraintStale(constraint, parsed.conditions, now)) add('SPEC_STALE_SUBSTITUTE', `${row.attr}=${row.value} は制約${id}（${constraint.vendor}・上限${Number(constraint.cap).toLocaleString('ja-JP')}円・締切${constraint.deadline || 'なし'}）で決まった代替です。いまの条件は ${parsed.conditions.vendor || '未記載'}・上限${Number(parsed.conditions.cap).toLocaleString('ja-JP')}円。元の指示の値（${expected?.value || '元の指示に無い'}）の価格を取り直し、成り立つなら元に戻してください`, row.attr);
    }
    if (expected && !equal && !parsed.diffs.some(diff => diff.attr === row.attr && sameSpec(row.attr, expected, diff.from, vocab) && compact(diff.to) === compact(row.value) && diff.reason)) add('SPEC_DIFF_UNDECLARED', `${row.attr}：${expected.value} → ${row.value}（理由）を【元の指示との差分】に書いてください`, row.attr);
  }
  const selected = checkPurchaseCompare(text).table?.selected;
  if (selected && parsed.conditions.vendor && compact(selected) !== compact(parsed.conditions.vendor)) add('SPEC_ROUTE_CHANGED', `比較の選定${selected}と条件の業者${parsed.conditions.vendor}が違います。--reroute して価格・代替仕様を再検証してください`);
  if (ledger?.state === 'revalidate_required') {
    const remaining = ledger.items.filter(row => row.status === 'revalidate' || row.priceStatus === 'revalidate').map(row => `${row.attr}${row.priceStatus === 'revalidate' ? '（価格の取り直し）' : ''}`);
    add('SPEC_ROUTE_CHANGED', `経路変更後の再検証が未完了です。残り: ${remaining.join('、') || '価格・仕様'}。--revalidate で新条件の見積と判断を記録してください`);
  }
  for (const row of ledger?.items || []) if (row.origin === '判断待ち' && !findings.some(finding => finding.code === 'SPEC_PENDING' && finding.item === row.attr)) add('SPEC_PENDING', `${row.attr}は台帳で判断待ちです。先に判断を1点だけ聞くか、元の指示の値で進めてください`, row.attr);
  return { ok: !findings.length, findings, applies };
}

export function renderSpec(ledger, vocab = SPEC_VOCAB) {
  const cell = value => String(value ?? '').replaceAll('|', '｜').replace(/\r?\n/g, ' ');
  const row = values => `| ${values.map(cell).join(' | ')} |`;
  const conditions = ledger.conditions || {}, attrs = ledger.original.attrs;
  const diffs = ledger.items.filter(item => attrs[item.attr] && !sameSpec(item.attr, attrs[item.attr], item.value, vocab));
  return [
    `【元の指示】${ledger.original.ref || ''}「${cell(ledger.original.quote)}」`,
    `【条件】業者: ${conditions.vendor || ''}／上限: ${conditions.cap ?? ''}${conditions.cap != null ? '円' : ''}／締切: ${conditions.deadline || ''}`,
    '【注文仕様】', '| 項目 | 値 | 由来 | 根拠 |', '|---|---|---|---|',
    ...ledger.items.map(item => row([item.attr, item.value, item.origin, item.evidence])),
    '【制約】', '| ID | 内容 | 業者 | 上限 | 締切 |', '|---|---|---|---|---|',
    ...(ledger.constraints || []).map(item => row([item.id, item.text, item.vendor, item.cap == null ? '' : `${item.cap}円`, item.deadline])),
    '【元の指示との差分】',
    ...(diffs.length ? diffs.map(item => {
      const constraint = ledger.constraints.find(entry => entry.id === item.constraintId);
      const reason = item.evidence || (constraint && `${constraint.id}：${constraint.vendor}・${constraint.text}`) || '';
      return `- ${item.attr}：${attrs[item.attr].value} → ${item.value}（${cell(reason).replace(/[（）()]/g, '')}）`;
    }) : ['なし']),
  ].join('\n');
}
