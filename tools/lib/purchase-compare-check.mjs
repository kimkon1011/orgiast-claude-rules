import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REFERENCES = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'price-reference.json'), 'utf8'));
const SPEC_VOCAB = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'spec-vocab.json'), 'utf8'));
const PURCHASE_RE = /購入|発注|注文|買う|買い|手配|印刷|カート|決済/u;
const PRICE_RE = /\d[\d,]*\s*円|[¥￥]\s*\d|上限/u;
const ASK_RE = /承認|タップ|(?:進め|掲載|実行|発注|注文)して(?:よい|いい)か|進めて(?:よい|いい)|選んで|選択|どちらで|決めて|判断|お願い|よろしいですか|ますか？|でしょうか|推奨|可否|上限を.*(?:上げ|引き上げ)/u;
const STRICT_ASK_RE = /承認|上限|選んで|選択|どちらで|どれで|決めて|進めて(?:よい|いい|よろしい)|発注して(?:よい|いい|よろしい)|推奨|タップ/u;
const DONE_RE = /完了しました|確定しました|購入しました|注文しました|送信しました|注文番号\s*(?:[:：]|\d)|注文No\.?\s*(?:[:：]|\d)/u;
const AUTH_ONLY_RE = /本人認証|認証画面|パスワード|ログイン|サインイン|PayPay|3Dセキュア/u;
const NON_REQUEST_RE = /記録がありません|了承しています|承認事項として扱いません|私の側で進め|新しい判断は要りません|判断は終わって|前提どおり|提示済み|承認済み|べきでした|判断が要る点はありません/u;
const LIMIT_RE = /上限を[^\n。]*(?:上げ|引き上げ)/u;
const EMPTY_RE = /^(?:|[-—―ー?？]|未確認)$/u;
const VALID_EXEMPT_RE = /^(?:金さん指定|継続契約|追加購入（同一品）|合計3,000円未満|1社のみ取扱)/u;
const RUSH_RE = /締切|急ぎ|時間がない|至急/u;

function finding(code, severity, message, extra = {}) { return { code, severity, message, ...extra }; }
function money(value) {
  const amounts = [...String(value || '').matchAll(/(\d[\d,]*)\s*円/gu)]
    .map(match => Number(match[1].replaceAll(',', '')));
  return amounts.length ? Math.max(...amounts) : null;
}
function clean(value) {
  return String(value ?? '')
    .replace(/^[\s　]*(?:\*\*|__)+|(?:\*\*|__)+[\s　]*$/gu, '')
    .trim();
}
function blockOf(text) {
  const source = String(text ?? '');
  const start = source.search(/【同条件比較】/u);
  if (start < 0) return null;
  const tail = source.slice(start);
  const lines = tail.split(/\r?\n/);
  const kept = [];
  let blanks = 0;
  for (const [index, line] of lines.entries()) {
    if (index > 0 && /^【/.test(line)) break;
    if (!line.trim()) { blanks++; if (blanks >= 2) break; } else blanks = 0;
    kept.push(line);
  }
  return kept.join('\n').trim();
}
function canonicalHeader(value) {
  const header = clean(value);
  if (/締切|締め切り|期限/u.test(header)) return 'deadline';
  if (/業者|会社|ベンダー|販売元|発注先/u.test(header)) return 'vendor';
  if (/価格|金額|総額|合計|税込/u.test(header)) return 'price';
  if (/着日|納期|到着|着/u.test(header)) return 'arrival';
  return null;
}
function row(values, mapping = {}) {
  const result = {};
  for (const [index, value] of values.entries()) if (mapping[index]) result[mapping[index]] = clean(value);
  const joined = values.join(' ');
  result.outside = /条件外|保証なし|保証されない|不確実|間に合わ|対象外/u.test(joined)
    || values.some(value => /^(?:不可|×)$/u.test(clean(value)));
  result.excluded = /比較対象外/u.test(joined);
  result.amount = result.outside ? null : money(result.price);
  result.estimated = /[〜~]|約/u.test(result.price || '');
  result.shippingExcluded = /(?:＋|\+)送料|送料別|送料未込/u.test(result.price || '');
  return result;
}
function parseRows(block) {
  const lines = block.split(/\r?\n/);
  const selectionIndex = lines.findIndex(line => /^選定\s*[:：]/u.test(clean(line)));
  const comparisonLines = selectionIndex >= 0 ? lines.slice(0, selectionIndex) : lines;
  const rows = [];
  let mapping = null;
  for (const line of comparisonLines) {
    if (/^\s*\|/.test(line)) {
      const cells = line.replace(/^\s*\||\|\s*$/g, '').split('|').map(clean);
      if (cells.every(cell => /^:?-{3,}:?$/.test(cell))) continue;
      const headers = cells.map(canonicalHeader);
      if (headers.includes('vendor') && headers.includes('price')) { mapping = Object.fromEntries(headers.map((key, i) => [i, key]).filter(([, key]) => key)); continue; }
      if (mapping) rows.push(row(cells, mapping));
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s*(.+)$/u);
    if (!bullet || !/(?:業者|会社|ベンダー)\s*[:：]/u.test(bullet[1])) continue;
    const values = {};
    for (const part of bullet[1].split(/\s*[／/]\s*/)) {
      const pair = part.match(/^([^:：]+)[:：]\s*(.*)$/u);
      const key = pair && canonicalHeader(pair[1]);
      if (key) values[key] = clean(pair[2]);
    }
    rows.push(row(['vendor', 'price', 'arrival', 'deadline'].map(key => values[key] || ''), { 0: 'vendor', 1: 'price', 2: 'arrival', 3: 'deadline' }));
  }
  for (const line of comparisonLines) {
    const match = clean(line).match(/^\s*(?:[-*]\s*)?比較対象外\s*[:：]\s*([^（(：:]+)(.*)$/u);
    if (match && !rows.some(item => item.vendor === clean(match[1]))) rows.push({ vendor: clean(match[1]), price: '', arrival: '', deadline: '', outside: true, excluded: true, amount: null, reason: clean(match[2]) });
  }
  return rows.filter(item => item.vendor && !/業者|会社|ベンダー/u.test(item.vendor));
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}
function quantity(text) {
  const match = String(text).match(/(\d[\d,]*)\s*枚/u);
  if (match) {
    const multiplier = String(text).match(/[×xX]\s*(\d[\d,]*)/u);
    return Number(match[1].replaceAll(',', '')) * (multiplier ? Number(multiplier[1].replaceAll(',', '')) : 1);
  }
  return null;
}
function referenceFindings(text) {
  const qty = quantity(text);
  if (!qty) return [];
  const ref = REFERENCES.find(item => new RegExp(item.match, 'u').test(text))
    || REFERENCES.find(item => item.category.startsWith('印刷-') && /印刷/u.test(text));
  if (!ref) return [];
  const perKind = String(text).match(/1種あたり[^\d]{0,12}(?:税込)?\s*(\d[\d,]*)\s*円/u);
  const amounts = [...String(text).matchAll(/(\d[\d,]*)\s*円/gu)].map(match => Number(match[1].replaceAll(',', ''))).filter(value => value >= qty);
  const amount = perKind ? Number(perKind[1].replaceAll(',', '')) : amounts.length ? Math.max(...amounts) : null;
  if (!amount || amount / qty <= ref.typicalPerUnit[1] * 2) return [];
  return [finding('PC_REF_OUTLIER', 'warn', `${ref.category}の1${ref.unit}あたり${(amount / qty).toFixed(1)}円は参照上限${ref.typicalPerUnit[1]}円の2倍超。数量・仕様・割増を確かめる`, { category: ref.category })];
}

function paragraphs(text) {
  const result = [];
  let current = [];
  const flush = () => {
    const value = current.join('\n').trim();
    if (value) result.push(value);
    current = [];
  };
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) { flush(); continue; }
    if (/^\s*(?:AIの効率のために|ボード版)/u.test(line)) flush();
    if (/^\s*(?:[-*・]|\d+[.)、]|[①-⑳])\s*/u.test(line) && current.length) flush();
    current.push(line);
  }
  flush();
  return result;
}

function purchaseRequestParagraph(text, askRe = ASK_RE) {
  if (!PRICE_RE.test(text)) return null;
  return paragraphs(text).find(paragraph => PURCHASE_RE.test(paragraph) && askRe.test(paragraph)
    && !DONE_RE.test(paragraph) && !AUTH_ONLY_RE.test(paragraph) && !NON_REQUEST_RE.test(paragraph)
    && !/^\s*&gt;/u.test(paragraph) && !/返信「[^」]*(?:注文|購入)[^」]*お願い/u.test(paragraph)) || null;
}

function hasVendorPriceTable(text) {
  return String(text ?? '').split(/\r?\n/).some(line => {
    if (!/^\s*\|/u.test(line)) return false;
    const headers = line.replace(/^\s*\||\|\s*$/gu, '').split('|').map(canonicalHeader);
    return headers.includes('vendor') && headers.includes('price');
  });
}

function structuralPurchaseRequest(text, askRe = ASK_RE) {
  const source = String(text ?? '');
  const structure = hasVendorPriceTable(source)
    || /^[\s　]*(?:\*\*|__)*選定\s*[:：]/mu.test(source)
    || /【同条件比較】/u.test(source);
  return structure && PURCHASE_RE.test(source) && PRICE_RE.test(source) && askRe.test(source)
    && !DONE_RE.test(source) && !AUTH_ONLY_RE.test(source) && !NON_REQUEST_RE.test(source);
}

function isAuthOnlyRequest(source) {
  return AUTH_ONLY_RE.test(source) && specVocabularyKinds(source).length < 2
    && !/\d[\d,]*\s*(?:枚|部)/u.test(source);
}

function specVocabularyKinds(source) {
  const text = String(source).normalize('NFKC').toLowerCase();
  return ['用紙', '面', '色'].filter(attr => Object.values(SPEC_VOCAB[attr]).flat().some(word => text.includes(word.toLowerCase())))
    .concat(SPEC_VOCAB.サイズ.some(word => new RegExp(`(?<![a-z0-9])${word}(?![0-9])`, 'iu').test(text)) ? ['サイズ'] : []);
}

export function isPurchaseApproval(text, opts = {}) {
  const source = String(text ?? '');
  const askRe = opts.strictAsk === true ? STRICT_ASK_RE : ASK_RE;
  const requestParagraph = purchaseRequestParagraph(source, askRe);
  const specAsk = opts.strictAsk === true && /お願い/u.test(source)
    && specVocabularyKinds(source).length >= 2;
  const strictDocumentRequest = opts.strictAsk === true
    && PURCHASE_RE.test(source) && PRICE_RE.test(source) && (STRICT_ASK_RE.test(source) || specAsk)
    && !DONE_RE.test(source) && !isAuthOnlyRequest(source) && !NON_REQUEST_RE.test(source);
  return Boolean(requestParagraph) || structuralPurchaseRequest(source, askRe) || strictDocumentRequest;
}

export function checkPurchaseCompare(text, opts = {}) {
  const source = String(text ?? '');
  const applies = isPurchaseApproval(source, opts);
  const kind = LIMIT_RE.test(source) ? 'limit-raise' : 'purchase';
  const findings = referenceFindings(source);
  if (!applies) return { ok: findings.every(item => item.severity !== 'reject'), applies: false, kind, table: null, findings };
  const exempt = source.match(/\[比較免除\s*[:：]\s*([^\]]+)\]/u)?.[1]?.trim();
  const validExempt = exempt && VALID_EXEMPT_RE.test(exempt);
  if (exempt && (!validExempt || RUSH_RE.test(exempt))) findings.push(finding('PC_EXEMPT_INVALID', 'reject', '締切が迫っても比較は省かない。3社だけを5分で並べる（tools/purchase-compare.mjs --template）'));
  const block = blockOf(source);
  if (!block) {
    if (!validExempt) findings.push(finding(kind === 'limit-raise' ? 'PC_LIMIT_RAISE_NO_TABLE' : 'PC_NO_TABLE', 'reject', kind === 'limit-raise'
      ? '上限の引き上げは、前提（価格）が崩れた合図。引き上げを聞く前に同条件で比べ直す'
      : `購入の承認提示には同条件の比較表（業者・税込総額・着日・注文締切、3社以上）を付ける。締切が迫っていても省かない${hasVendorPriceTable(source) ? '。表はあるが【同条件比較】と「条件:」の型にする' : /同じ条件|最安|次点/u.test(source) ? '。比較の中身は表の型へ' : ''}`));
    return { ok: findings.every(item => item.severity !== 'reject'), applies, kind, table: null, findings };
  }
  const condition = block.match(/^[\s　]*(?:\*\*|__)*【同条件比較】[^\n]*条件\s*[:：]\s*(.+)$/mu)?.[1]?.trim();
  const rows = parseRows(block);
  const selectionLine = block.split(/\r?\n/).map(clean)
    .map(line => line.match(/^選定\s*[:：]\s*(.+)$/u)?.[1]?.trim())
    .find(Boolean);
  const selectedName = selectionLine?.match(/^([^（(：:]+)/u)?.[1]?.trim() || null;
  const priced = rows.filter(item => !item.outside && item.amount !== null);
  if (!condition) findings.push(finding('PC_NO_CONDITION', 'reject', '同条件比較の見出しに、空でない「条件:」を書く'));
  if (rows.length < 3 && !validExempt) findings.push(finding('PC_TOO_FEW', 'reject', '同条件で3社以上を並べる。比較できない業者は理由つきの「比較対象外:」にする'));
  for (const item of rows.filter(item => !item.outside)) {
    if (item.amount === null || EMPTY_RE.test(item.arrival) || EMPTY_RE.test(item.deadline)) findings.push(finding('PC_ROW_INCOMPLETE', 'reject', `${item.vendor}の税込総額・着日・注文締切を埋める`));
  }
  if (priced.length < 2) findings.push(finding('PC_ROW_INCOMPLETE', 'reject', '価格の入った条件適合業者を2社以上にする'));
  if (!selectionLine) findings.push(finding('PC_NO_SELECTION', 'reject', '比較表の末尾に「選定: 業者名（理由）」を書く'));
  const cheapestPool = priced.some(item => !item.estimated) ? priced.filter(item => !item.estimated) : priced;
  const cheapest = cheapestPool.reduce((best, item) => !best || item.amount < best.amount ? item : best, null);
  const selected = rows.find(item => selectedName && (item.vendor === selectedName || selectedName.includes(item.vendor)));
  if (selected?.amount && cheapest && selected.amount >= cheapest.amount * 1.1) {
    const reason = /理由\s*[:：]|[（(][^）)]*(?:品質|仕様|実績|在庫|指定|納期確実|受取)[^）)]*[）)]/u.test(selectionLine);
    if (!reason) findings.push(finding('PC_NOT_CHEAPEST', 'reject', `選定した${selected.vendor}は最安の${cheapest.vendor}より${(selected.amount - cheapest.amount).toLocaleString('ja-JP')}円高い。最安以外なら品質・仕様・在庫・納期確実性等の理由を書く`, { selected: selected.vendor, cheapest: cheapest.vendor }));
  }
  for (const item of priced) {
    const others = priced.filter(other => other !== item).map(other => other.amount);
    if (!others.length) continue;
    const base = median(others);
    if (item.amount >= base * 3) findings.push(finding('PC_OUTLIER', selected === item ? 'reject' : 'warn', `${item.vendor}は相場から大きく外れる（中央値の${(item.amount / base).toFixed(1)}倍）。割増・条件の違いを確かめる`, { vendor: item.vendor }));
  }
  return { ok: findings.every(item => item.severity !== 'reject'), applies, kind,
    table: { condition, rows, selection: selectedName, selected: selected?.vendor || selectedName, cheapest: cheapest?.vendor || null }, findings };
}

export function formatPurchaseCompareFindings(findings = []) {
  const fixes = {
    PC_NO_TABLE: '直し方: 比較の中身を【同条件比較】の表の型へ移す。', PC_LIMIT_RAISE_NO_TABLE: '直し方: 上限を聞く前に同条件の価格を取り直す。',
    PC_NO_CONDITION: '直し方: 見出しに条件を1行で固定する。', PC_TOO_FEW: '直し方: 3社、または理由つき比較対象外を含めて3社にする。',
    PC_ROW_INCOMPLETE: '直し方: 条件適合行の税込総額・着日・注文締切を埋める。', PC_NO_SELECTION: '直し方: 最後に選定と理由を書く。',
    PC_NOT_CHEAPEST: '直し方: 最安へ直すか、最安を選ばない業務上の理由を書く。', PC_OUTLIER: '直し方: 割増と条件差を再確認する。',
    PC_REF_OUTLIER: '直し方: 数量と総額から単価を再計算し、相場との差を確認する。', PC_EXEMPT_INVALID: '直し方: 締切を免除理由にせず、3社を5分で並べる。',
  };
  return ['購入比較チェック: 差し戻し・警告', ...findings.flatMap(item => [`- ${item.code} [${item.severity}]: ${item.message}`, fixes[item.code] || '直し方: 条件と金額を確認する。']), 'node tools/purchase-compare.mjs --template --category <分類>'].join('\n');
}
