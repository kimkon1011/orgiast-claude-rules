import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkPurchaseCompare } from './purchase-compare-check.mjs';
import { checkOrderSpec, isOrderSpecTarget } from './order-spec-check.mjs';
import { checkNumbering } from './numbering-check.mjs';

const PRODUCT_URL_RE = /https?:\/\/(?:www\.)?(?:amazon\.co\.jp\/(?:[^\s|)]+\/)?dp\/[A-Z0-9]+|amzn\.to\/[^\s|)]+|item\.rakuten\.co\.jp\/[^\s|)]+|yodobashi\.com\/product\/[^\s|)]+|monotaro\.com\/g\/[^\s|)]+|askul\.co\.jp\/p\/[^\s|)]+|(?:store\.)?shopping\.yahoo\.co\.jp\/[^\s|)]+|lohaco\.yahoo\.co\.jp\/[^\s|)]+)/giu;
const SOURCE_ID_RE = /\d{8}-\d{4}-\d{3}-[\w-]+/gu;
export const PURCHASE_CANDIDATE_TEMPLATE = `【購入候補】条件:
| 品目 | 採用（URL） | 単価 | 数量 | 購入可能数量（上限・在庫・販売単位） | 比較1 | 比較2 | 個数計算（仕様・計算・照合） | 代替ショップ |
|---|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |  |`;

const finding = (code, severity, message, extra = {}) => ({ code, severity, message, ...extra });
const normalizeNewlines = value => String(value ?? '').replace(/\r\n/g, '\n');
const clean = value => String(value ?? '').replace(/^\s*\|?|\|?\s*$/g, '').trim();
export function formatJudgmentFinding(row) {
  if (row.code === 'JUDGE_URL_NOT_IN_SOURCE' && row.url) return `${row.message}: ${row.url}`;
  if (row.code?.startsWith('PCAND_') && row.item) return `${row.message}（${row.item}）`;
  return row.message;
}
export function productUrls(text) { return [...String(text ?? '').matchAll(PRODUCT_URL_RE)].map(match => match[0]); }
export function canonicalProductUrl(value) {
  try {
    const url = new URL(value);
    const amazon = url.hostname.replace(/^www\./, '') === 'amazon.co.jp' && url.pathname.match(/\/dp\/([A-Z0-9]+)/i);
    if (amazon) return `amazon.co.jp/dp/${amazon[1].toUpperCase()}`;
    url.search = ''; url.hash = '';
    url.pathname = url.pathname.replace(/\/ref=[^/]+.*$/i, '').replace(/\/$/, '');
    return `${url.hostname.replace(/^www\./, '').toLowerCase()}${url.pathname}`;
  } catch { return value; }
}

export function detectJudgmentKinds(text) {
  const source = String(text ?? '');
  const kinds = [];
  const paragraphs = source.split(/\r?\n\s*\r?\n/).filter(Boolean);
  const itemLine = line => /(?:×|x|X)\s*\d+|\d+\s*(?:セット|個|本|枚|袋|箱|冊|パック|点|台|組|巻)/u.test(line);
  const shops = /Amazon|アマゾン|楽天|ヨドバシ|モノタロウ|アスクル|Yahoo|ヤフー|ダイソー|100円ショップ/iu;
  const delegation = /(?:014へ|担当へ|Claude Codeへ|依頼しました|依頼します|014に(?:着手)?指示|担当(?:Claude Code)?[（(]?014[）)]?が)/u;
  const delegationOnly = paragraph => delegation.test(paragraph)
    && productUrls(paragraph).length === 0
    && !/\d[\d,]*(?:\.\d+)?\s*円/u.test(paragraph)
    && !paragraph.split(/\r?\n/).some(line => shops.test(line) && itemLine(line));
  const judgmentParagraphs = paragraphs.filter(paragraph => !delegationOnly(paragraph));
  const judgmentSource = judgmentParagraphs.join('\n\n');
  const blocks = judgmentSource.split(/(?=^\s*(?:#{1,6}\s|【[^】]+】\s*$))/gmu).filter(Boolean);
  if (blocks.some(block => shops.test(block) && block.split(/\r?\n/).some(itemLine)
    && (productUrls(block).length > 0 || /(?:商品ページ|型番|品番|ASIN|買え|買って|カートに)/iu.test(block))
    && !/(?:順番に回答と進捗|への回答)/u.test(block)
    && !/(?:注文を確定しました|注文しました|購入しました|注文完了|発注そのものは完了)/u.test(block))) kinds.push('purchase-candidate');
  const vendorExcluded = /^\s*承認待ち/u.test(source)
    || /(?:再掲します|承認待ちの(?:再掲|プッシュ)|未完作業の追いかけ|未返信の質問・報告|完了(?:しました|し|済み)|実施済み|取り下げました|確定しました|注文結果|購入URL|判断[^\n]{0,30}お待ち|実行指示に変換|返信を待っている間)/u.test(source)
    || /いま[^。\n]{0,80}送[^。\n]{0,30}着信/u.test(source);
  const structuredVendor = !vendorExcluded && /(?:A案|A＝)[\s\S]*(?:B案|B＝)/u.test(source)
    && /(?:推奨|おすすめ)/u.test(source) && /購入|発注|注文|印刷|手配|前払い/u.test(source) && /\d[\d,]*(?:\.\d+)?\s*(?:円|万円)/u.test(source);
  const apiDecisionVendor = !vendorExcluded && /結論[\s\S]{0,300}正解[\s\S]{0,300}決める点[\s\S]{0,100}上限額[\s\S]{0,500}推奨/u.test(source);
  const choiceVendor = !vendorExcluded && /(?:出す|選ぶ|確定させる)か[\s\S]{0,300}(?:か|推奨)/u.test(source)
    && /印刷|購入|発注|注文/u.test(source) && /\d[\d,]*(?:\.\d+)?\s*(?:円|万円)/u.test(source);
  const switchVendor = !vendorExcluded && /切り替え/u.test(source) && /印刷|購入|発注|注文/u.test(source)
    && /\d[\d,]*(?:\.\d+)?\s*(?:円|万円)/u.test(source) && /(?:最安|納期|締切)/u.test(source);
  const selfJudgedVendor = judgmentParagraphs.some(paragraph =>
    /(?:私の判断(?:は|で)|私が(?:決め|選び|選定し|確定させ|絞)|こちらで(?:決め|選び|選定))/u.test(paragraph)
    && /購入|発注|注文|買|店|在庫|通販|URL/u.test(paragraph)
    && !delegation.test(paragraph));
  if (/【同条件比較】/u.test(judgmentSource) || /選定[:：]/u.test(judgmentSource) || structuredVendor || apiDecisionVendor || choiceVendor || switchVendor || selfJudgedVendor || (!vendorExcluded && judgmentParagraphs.some(paragraph =>
    /(?:選ぶ|選び|選ん|決める|決めま|決定|最安|推奨|おすすめ|切り替え)/u.test(paragraph)
    && /購入|発注|注文|印刷|手配/u.test(paragraph) && /\d[\d,]*(?:\.\d+)?\s*円/u.test(paragraph)
    && !/(?:確定しました|注文しました|発注そのものは完了|金さんの判断で|金さんが決めた)/u.test(paragraph)))) kinds.push('vendor-selection');
  const rootExcluded = /^\s*(?:承認待ち|まだ完成ではありません)/u.test(source) || /カイゼンシートの様式設計/u.test(source);
  const root = !rootExcluded && (paragraphs.some(paragraph => (/(?:真因|根本原因|根本)\s*(?:は|が|です|:|：)|なぜ\s*(?:を\s*)?\d|(?:発生原因|流出原因)\s*[:：]\s*\S/u.test(paragraph)
    && !/(?:依頼しました|指示しました|登録しました|014へ|担当へ)/u.test(paragraph)
    && !/「[^」]*(?:なぜを5回|カイゼン)[^」]*」/u.test(paragraph))
    || /(?:その|この)[^。\n]{0,80}(?:確認|照合)[^。\n]{0,40}(?:飛ば|省い)[^。\n]{0,20}結果/u.test(paragraph))
    || /求める成果[\s\S]{0,200}根本原因/u.test(source));
  if (root) kinds.push('root-cause');
  return [...new Set(kinds)];
}

function readSmall(file) {
  const stat = fs.statSync(file);
  return stat.size <= 2 * 1024 * 1024 ? normalizeNewlines(fs.readFileSync(file, 'utf8')) : '';
}
function sectionFor(text, id) {
  const lines = text.split(/\r?\n/), start = lines.findIndex(line => /^#{1,6}\s/.test(line) && line.includes(id));
  if (start < 0) return null;
  const depth = lines[start].match(/^#+/)[0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^#{1,6}\s/.test(lines[i]) && lines[i].match(/^#+/)[0].length <= depth) { end = i; break; }
  return lines.slice(start, end).join('\n');
}
export function loadSourceRecord(roots, id) {
  const empty = { found: false, done: false, text: '', where: [] };
  const existing = [...new Set((Array.isArray(roots) ? roots : [roots]).filter(Boolean).map(root => path.resolve(root)))].filter(root => fs.existsSync(root));
  if (!existing.length) return empty;
  for (const root of existing) for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.endsWith(`-${id}`)) {
      const chunks = [], where = [], dir = path.join(root, entry.name), done = fs.existsSync(path.join(dir, 'DONE.txt'));
      for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.md'))) {
        const full = path.join(dir, file); chunks.push(readSmall(full)); where.push(full);
      }
      return { found: true, done, text: chunks.join('\n'), where };
    }
  }
  for (const root of existing) for (const name of fs.readdirSync(root).filter(name => /^summary-.*\.md$/u.test(name))) {
    const full = path.join(root, name), section = sectionFor(readSmall(full), id);
    if (section) return { found: true, done: /状態：\*\*完了|###\s+結論/u.test(section), text: section, where: [full] };
  }
  return empty;
}

export function checkJudgeSource(text, { reports, sourceRoots } = {}) {
  const kinds = detectJudgmentKinds(text);
  if (!kinds.length) return { ok: true, applies: false, findings: [], source: null };
  const line = String(text).split(/\r?\n/).find(row => /【判断元】/u.test(row));
  if (!line) return { ok: false, applies: true, findings: [finding('JUDGE_NO_SOURCE', 'reject', '選定・判断は担当Claude Codeの仕事です。指示IDを【判断元】に書くか、担当へ依頼してから出してください')], source: null };
  if (/金さん指定（[^）]*(?:\d{1,2}:\d{2}|「[^」]+」)[^）]*）/u.test(line)) return { ok: true, applies: true, findings: [], source: { kind: 'kim', done: true, text: line } };
  const ids = [...line.matchAll(SOURCE_ID_RE)].map(match => match[0]);
  if (!ids.length) return { ok: false, applies: true, findings: [finding('JUDGE_NO_SOURCE', 'reject', '【判断元】に指示ID、または時刻・引用つきの金さん指定を書いてください')], source: null };
  const roots = sourceRoots ?? [reports, path.join(os.homedir(), 'gb-reports')];
  if (!(Array.isArray(roots) ? roots : [roots]).some(root => root && fs.existsSync(root))) return { ok: true, applies: true, findings: [finding('JUDGE_SOURCE_UNVERIFIED', 'warn', '判断元の記録場所を読めないため照合できません')], source: { ids, done: false } };
  const records = ids.map(id => ({ id, ...loadSourceRecord(roots, id) }));
  const findings = [];
  for (const record of records) {
    if (!record.found) findings.push(finding('JUDGE_SOURCE_NOT_FOUND', 'reject', `判断元 ${record.id} の記録がありません`));
    else if (!record.done) findings.push(finding('JUDGE_SOURCE_NOT_DONE', 'reject', `判断元 ${record.id} は未完了です`));
  }
  const sourceText = records.map(record => record.text).join('\n');
  if (records.every(record => record.found)) for (const url of productUrls(text)) {
    if (!productUrls(sourceText).map(canonicalProductUrl).includes(canonicalProductUrl(url))) findings.push(finding('JUDGE_URL_NOT_IN_SOURCE', 'reject', '本文の商品URLが判断元の記録にありません', { url }));
  }
  const source = { ids, records, found: records.every(r => r.found), done: records.every(r => r.done), text: sourceText };
  return { ok: findings.every(row => row.severity !== 'reject'), applies: true, findings, source };
}

function purchaseBlock(text) {
  const lines = String(text).split(/\r?\n/), start = lines.findIndex(line => /【購入候補】/u.test(line));
  if (start < 0) return null;
  const kept = [];
  for (let i = start; i < lines.length; i++) { if (i > start && /^【/.test(lines[i])) break; if (i > start && !lines[i].trim() && !lines[i + 1]?.trim()) break; kept.push(lines[i]); }
  return kept;
}
function candidateRows(block) {
  const table = block?.filter(line => /^\s*\|/.test(line)) || [];
  if (table.length < 3) return null;
  const cells = line => line.replace(/^\s*\||\|\s*$/g, '').split('|').map(clean);
  const headers = cells(table[0]);
  const index = patterns => headers.findIndex(header => patterns.some(pattern => header.includes(pattern)));
  const map = { item: index(['品目']), adopted: index(['採用']), unit: index(['単価']), qty: index(['数量']), available: index(['購入可能数量', '上限', '在庫', '販売単位']), compare1: index(['比較1']), compare2: index(['比較2']), calc: index(['個数計算', '仕様', '計算', '照合']), alt: index(['代替ショップ']) };
  if (Object.values(map).some(value => value < 0)) return null;
  return table.slice(2).map(cells).filter(values => values.some(Boolean)).map(values => Object.fromEntries(Object.entries(map).map(([key, i]) => [key, values[i] || ''])));
}
export function checkPurchaseCandidates(text, { source, sourceFindings = [] } = {}) {
  if (!detectJudgmentKinds(text).includes('purchase-candidate')) return { ok: true, applies: false, findings: [], rows: null };
  const rows = candidateRows(purchaseBlock(text));
  const findings = [];
  if (!rows) {
    const relayed = source?.done && !sourceFindings.some(row => row.code === 'JUDGE_URL_NOT_IN_SOURCE');
    if (!relayed) findings.push(finding('PCAND_NO_TABLE', 'reject', `購入候補表がありません。\n${PURCHASE_CANDIDATE_TEMPLATE}`));
    return { ok: !findings.length, applies: true, findings, rows: null };
  }
  for (const row of rows) {
    if (!/最大\s*\d|在庫|残り\s*\d|\d+\s*(?:個|本|枚|冊)単位|販売単位|入り?/u.test(row.available)) findings.push(finding('PCAND_QTY', 'reject', '購入可能数量に上限・在庫・販売単位を書いてください', { item: row.item }));
    if (![row.compare1, row.compare2].every(value => /\d[\d,]*\s*円|円\/個/u.test(value))) findings.push(finding('PCAND_COMPARE2', 'reject', '比較1・比較2の両方に金額を書いてください', { item: row.item }));
    if (!/仕様|指示|基準|[×x＊*]|＝|=/u.test(row.calc)) findings.push(finding('PCAND_CALC', 'reject', '個数計算に仕様・指示・基準または式を書いてください', { item: row.item }));
    const adoptedHosts = productUrls(row.adopted).map(value => { try { return new URL(value).hostname.replace(/^www\./, ''); } catch { return ''; } });
    const altHosts = [...row.alt.matchAll(/https?:\/\/[^\s|)]+/giu)].map(match => { try { return new URL(match[0]).hostname.replace(/^www\./, ''); } catch { return ''; } });
    if (!altHosts.some(host => host && !adoptedHosts.includes(host))) findings.push(finding('PCAND_ALT_URL', 'reject', '採用URLと別ドメインの代替ショップURLを書いてください', { item: row.item }));
  }
  for (const line of String(text).split(/\r?\n/).filter(line => /\d+種/u.test(line))) if (!/種類数|個数ではない/u.test(line)) findings.push(finding('PCAND_SPEC_COUNT', 'warn', '「種」は種類数で、個数ではないことを明記してください'));
  return { ok: findings.every(row => row.severity !== 'reject'), applies: true, findings, rows };
}

function parseInterim(file, now) {
  const text = normalizeNewlines(fs.readFileSync(file, 'utf8')), id = path.basename(file, '.md');
  const get = label => text.match(new RegExp(`^- ${label}:\\s*(.+)$`, 'mu'))?.[1]?.trim();
  try {
    const incident = Number(get('事故')?.match(/^\d+/u)?.[0]), order = get('カイゼン指示'), issued = get('発行'), expires = get('期限');
    const kinds = get('対象')?.split(/\s*,\s*/).filter(Boolean), checks = get('機械チェック')?.split(/\s*[・,]\s*/).filter(Boolean), manual = get('手作業チェック');
    if (!incident || !order || !issued || !expires || !kinds || !checks || !manual) throw new Error('必須項目不足');
    const expiresAt = new Date(`${expires}T23:59:59+09:00`), issuedAt = new Date(issued.replace(' ', 'T') + ':00+09:00');
    if (!Number.isFinite(expiresAt.getTime()) || !Number.isFinite(issuedAt.getTime())) throw new Error('日時不正');
    return { id, incident, order, issuedAt: issuedAt.toISOString(), expiresAt: expiresAt.toISOString(), active: new Date(now) <= expiresAt, kinds, checks, manual, file };
  } catch (error) { return { id, error: error.message, file }; }
}
export function loadInterimRules(reports, now = new Date()) {
  const dir = reports && path.join(reports, 'kaizen-interim');
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(name => /^K-.*\.md$/u.test(name)).sort().map(name => parseInterim(path.join(dir, name), now));
}

const CHECK_CODES = { 'original-text': /^ORIG_/, 'judge-source': /^JUDGE_/, 'pcand-qty': /^PCAND_QTY$/, 'pcand-compare2': /^PCAND_COMPARE2$/, 'pcand-calc': /^PCAND_CALC$/, 'pcand-alt-url': /^PCAND_ALT_URL$/, 'vendor-compare3': /^PC_/ };
Object.assign(CHECK_CODES, { 'spec-table': /^SPEC_(TABLE|ORIGINAL)_MISSING$/, 'spec-pending': /^SPEC_PENDING$/,
  'spec-stale-substitute': /^SPEC_(STALE_SUBSTITUTE|SUBSTITUTE_NO_CONSTRAINT|ROUTE_CHANGED)$/,
  'spec-diff-undeclared': /^SPEC_DIFF_UNDECLARED$/, 'spec-origin': /^SPEC_ORIGIN_/, 'spec-fail-cost': /^SPEC_FAIL_COST$/ });
export function evaluateJudgment(text, { reports, sourceRoots, now = new Date(), checkSpecs = true } = {}) {
  text = normalizeNewlines(text);
  const kinds = detectJudgmentKinds(text);
  const specKinds = checkSpecs && isOrderSpecTarget(text) ? ['purchase-approval', 'spec-change', ...(/切り替え|切替|に変更|乗り換え/u.test(text) ? ['vendor-switch'] : [])] : [];
  const rules = loadInterimRules(reports, now).filter(rule => rule.active && !rule.error && rule.kinds.some(kind => [...kinds, ...specKinds].includes(kind))
    && (checkSpecs || !rule.checks.every(check => check.startsWith('spec-'))));
  if (specKinds.length && rules.some(rule => rule.checks.some(check => check.startsWith('spec-')))) kinds.push(...specKinds);
  if (!kinds.length) return { ok: true, kinds, findings: [], interim: [], source: null };
  const judge = checkJudgeSource(text, { reports, sourceRoots });
  const candidates = checkPurchaseCandidates(text, { source: judge.source, sourceFindings: judge.findings });
  const comparison = kinds.includes('vendor-selection') ? checkPurchaseCompare(text) : { findings: [] };
  const findings = [...judge.findings, ...candidates.findings, ...comparison.findings];
  if (rules.some(rule => rule.checks.some(check => check.startsWith('spec-')))) findings.push(...checkOrderSpec(text, { now }).findings);
  if (rules.some(rule => rule.checks.includes('numbering'))) findings.push(...checkNumbering(text).findings.map(row => ({ ...row, severity: 'reject' })));
  const interim = rules.map(rule => {
    const codes = findings.filter(row => row.severity === 'reject' && rule.checks.some(check => check === 'numbering' ? /^NUM_/u.test(row.code) : CHECK_CODES[check]?.test(row.code))).map(row => row.code);
    const unknown = rule.checks.filter(check => !CHECK_CODES[check] && check !== 'numbering');
    for (const check of unknown) findings.push(finding('INTERIM_UNKNOWN_CHECK', 'warn', `${rule.id} の機械チェック ${check} は未知です`));
    return { id: rule.id, applied: true, passed: codes.length === 0, codes: [...new Set(codes)] };
  });
  return { ok: findings.every(row => row.severity !== 'reject'), kinds, findings, interim, source: judge.source };
}
