import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STRENGTH_FILE = path.join(ROOT, 'config', 'route-strength.json');

// ---- 判定に使う語彙（経路そのものは config/route-strength.json の aliases だけで判定。ハードコードしない） ----
const PURCHASE_HINT_RE = /購入|発注|注文|手配|買[いうい]|ギフト|プレゼント|印刷|チラシ|台紙|ポスター|候補/u;
const PRICE_RE = /\d[\d,]*\s*円|[¥￥]\s*\d/u;
const PRODUCT_URL_RE = /https?:\/\/|[a-z0-9][a-z0-9-]*\.(?:com|co\.jp|jp)\b/iu;
const ITEM_LIST_RE = /(?:^|\n)\s*(?:[①-⑳]|[(（]\d+[)）]|\d+[.、)）]|[-*・])\s*\S/mu;
const DONE_RE = /注文番号|注文No\.?|お問い合わせ番号|追跡番号|購入しました|注文しました|発注しました|確定しました|入荷しました|届きました|受け取りました|配送状況/u;
const DELEGATION_ORDER_RE = /へ\s*[：:]/u;
const ORDER_IMPERATIVE_RE = /(?:発注|注文|購入|手配|買)[ししててく]/u;
const CANDIDATE_MARK_RE = /候補|品目|【購入候補】|【経路表】|【同条件比較】/u;
const TABLE_ROW_RE = /^\s*\|/u;
const TABLE_HEADER_HINT_RE = /品目|経路|業者|採用/u;
const NEXT_DAY_RE = /明日|翌日|今日中|当日着|当日受取|(?:\d{1,2}\/\d{1,2}|\d{1,2}月\d{1,2}日)[^\n]{0,12}(?:着|届く|到着|受取)/u;
// 「3社のうち最安」のような選定理由は制約に数えない。制約の言い方（最安で・最安に・最安希望…）だけを取る
const CHEAPEST_RE = /最安[でにをの]|最安希望|最安優先|一番安い|安く|安い順|価格重視|費用を抑え/u;
const PRINT_ITEM_RE = /チラシ|台紙|ポスター|名刺|印刷物|パンフレット|印刷/u;
const SAME_DAY_RE = /当日|翌日/u;
const THIN_RE = /在庫なし|在庫切れ|売り切れ|見つからなかっ|見つからない|置き換え|代わりに/u;
const QUOTE_RE = /[「『][^」』]+[」』]/u;
const WHEN_RE = /\d{1,2}[:：]\d{2}|\d{4}[-/年]\d{1,2}|\d{1,2}[-/月]\d{1,2}/u;
const BAD_EXCLUDE_RE = /既定|いつも|開けない|開けませ|503|アクセスできない|アクセスできませ|見られない|見られませ/u;
const UNREACHABLE_RE = /開けない|開けませ|503|見られない|見られませ|アクセスできない|アクセスできませ/u;
const INSTRUCTION_ID_RE = /\d{8}-\d{4}-/u;
const PENDING_RESULT_RE = /返答待ち|回答待ち|確認待ち|未返信|未回答|待ち$/u;
const RECOMMEND_RE = /推奨|おすすめ|選定\s*[:：]/u;

const finding = (code, level, message, extra = {}) => ({ code, level, message, ...extra });

export function loadRouteStrength(file = STRENGTH_FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function stripQuoteLines(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').split('\n')
    .filter(line => !/^\s*(?:>|&gt;)/u.test(line)).join('\n');
}

function shopAliases(strength) {
  const seen = new Set();
  for (const def of Object.values(strength.kinds || {})) for (const route of def.routes || []) for (const alias of route.aliases || []) seen.add(alias);
  return [...seen];
}

function routeMatchesCell(cell, route) {
  const value = String(cell ?? '').toLowerCase();
  return (route.aliases || []).some(alias => value.includes(String(alias).toLowerCase()));
}

// ---- 対象の判定: 購入・手配の候補を出している文（品目と、URL・店名・価格のどれか） ----
export function isRouteCoverageTarget(text, strength = loadRouteStrength()) {
  const body = stripQuoteLines(text);
  if (!body.trim() || DONE_RE.test(body)) return false;
  // 社員あての発注・手配の実行依頼（判断の提示ではない）は対象外。purchase-compare の社員宛て除外と同じ考え。
  if (DELEGATION_ORDER_RE.test(body) && ORDER_IMPERATIVE_RE.test(body) && !CANDIDATE_MARK_RE.test(body)) return false;
  const anchor = PRICE_RE.test(body) || PRODUCT_URL_RE.test(body) || shopAliases(strength).some(alias => body.includes(alias));
  const items = ITEM_LIST_RE.test(body) || CANDIDATE_MARK_RE.test(body)
    || body.split('\n').some(line => TABLE_ROW_RE.test(line) && TABLE_HEADER_HINT_RE.test(line));
  return PURCHASE_HINT_RE.test(body) && anchor && items;
}

// ---- 制約の種類の判定 ----
export function detectConstraintKinds(text, strength = loadRouteStrength()) {
  const body = stripQuoteLines(text);
  const isPrint = PRINT_ITEM_RE.test(body) && (NEXT_DAY_RE.test(body) || SAME_DAY_RE.test(body));
  const kinds = [];
  if (isPrint) kinds.push('print-same-day');
  if (CHEAPEST_RE.test(body)) kinds.push('cheapest');
  // 印刷物は print-same-day の経路表（印刷5社）で見る。物品の next-day は重ねて求めない。
  if (!isPrint && NEXT_DAY_RE.test(body)) kinds.push('next-day');
  return kinds.length ? kinds : [...(strength.fallbackKinds || ['next-day', 'cheapest'])];
}

// ---- 【経路表】の読み取り ----
function cellsOf(line) {
  return line.replace(/^\s*\|/, '').replace(/\|\s*$/u, '').split('|').map(cell => cell.trim());
}
export function parseRouteTable(text) {
  const lines = String(text ?? '').split('\n');
  const start = lines.findIndex(line => /【経路表】/u.test(line));
  if (start < 0) return null;
  const kept = [];
  let blanks = 0;
  for (let i = start; i < lines.length; i++) {
    if (i > start && /^【/u.test(lines[i])) break;
    if (!lines[i].trim()) { blanks++; if (blanks >= 2) break; } else blanks = 0;
    kept.push(lines[i]);
  }
  const headerLine = kept[0];
  const tableLines = kept.filter(line => TABLE_ROW_RE.test(line));
  let map = null;
  const rows = [];
  for (const line of tableLines) {
    const cells = cellsOf(line);
    if (cells.every(cell => /^:?-{3,}:?$/.test(cell))) continue;
    if (map === null && cells.some(cell => /経路/u.test(cell)) && cells.some(cell => /状態/u.test(cell))) {
      map = { route: cells.findIndex(cell => /経路/u.test(cell)), strength: cells.findIndex(cell => /強さ/u.test(cell)), state: cells.findIndex(cell => /状態/u.test(cell)), result: cells.findIndex(cell => /結果/u.test(cell)) };
      continue;
    }
    const pick = index => index >= 0 && index < cells.length ? cells[index] : '';
    const at = map || { route: 0, strength: 1, state: 2, result: 3 };
    const route = pick(at.route), strength = pick(at.strength), state = pick(at.state), result = pick(at.result);
    if (!route && !state) continue;
    rows.push({ route, strength, state, result, text: [route, strength, state, result].join(' ') });
  }
  return { header: headerLine, rows };
}

// ---- 本体の判定 ----
export function checkRouteCoverage(text, { strength, now } = {}) {
  strength = strength || loadRouteStrength();
  const source = String(text ?? '').replace(/\r\n/g, '\n');
  const body = stripQuoteLines(source);
  const applies = isRouteCoverageTarget(source, strength);
  if (!applies) return { applies: false, ok: true, constraintKinds: [], findings: [], table: null };
  const constraintKinds = detectConstraintKinds(source, strength);
  const table = parseRouteTable(source);
  const findings = [];
  if (!table) {
    findings.push(finding('ROUTE_NO_TABLE', 'reject', '購入・手配の候補には【経路表】（最重要制約・必須経路・見た/委託/対象外）を付ける。node tools/route-coverage.mjs --template --constraint <種類> で表を出す'));
    return { applies: true, ok: false, constraintKinds, findings, table: null };
  }
  // 区切りは全角／だけ。半角スラッシュ（12/16 などの日付）は制約の中に含める
  const constraint = table.header.match(/最重要制約\s*[:：]\s*([^／\n]+)/u)?.[1]?.trim();
  const premise = table.header.match(/前提\s*[:：]\s*([^\n]+)/u)?.[1]?.trim();
  if (!constraint) findings.push(finding('ROUTE_NO_CONSTRAINT', 'reject', '【経路表】の見出しに「最重要制約:」を1行で書く（着日・場所・金額）'));
  if (!premise) findings.push(finding('ROUTE_NO_PREMISE', 'warn', '【経路表】の見出しに「前提:」（普段の経路・会員の有無）を書く'));
  const thin = THIN_RE.test(body);
  for (const kind of constraintKinds) {
    const def = strength.kinds?.[kind];
    if (!def) continue;
    const missing = (def.routes || []).filter(route => route.required && !table.rows.some(row => routeMatchesCell(row.route, route)));
    if (missing.length) {
      const names = missing.map(route => route.name);
      findings.push(finding('ROUTE_STRONG_MISSING', 'reject', `${def.label}（${kind}）の必須経路の行が【経路表】にありません: ${names.join('、')}`, { kind, routes: names }));
      if (thin) findings.push(finding('ROUTE_THIN_NOT_WIDENED', 'reject', `在庫なし・見つからない・置き換えの前に、まだ見ていない強い経路を見る: ${names.join('、')}`, { kind, routes: names }));
    }
  }
  for (const row of table.rows) {
    const name = row.route || '(経路名なし)';
    if (/^対象外/u.test(row.state)) {
      const hasQuote = QUOTE_RE.test(row.text);
      const hasWhen = WHEN_RE.test(row.text);
      const badReason = BAD_EXCLUDE_RE.test(row.text);
      if (!hasQuote || !hasWhen || badReason) findings.push(finding('ROUTE_EXCLUDED_NO_QUOTE', 'reject', `「対象外」は金さんの原文「」と日時を書く（${name}）。「既定・いつも・開けない・503」は理由にならない`));
    }
    const hasId = INSTRUCTION_ID_RE.test(row.text);
    if (!hasId && (UNREACHABLE_RE.test(row.text) || /^委託/u.test(row.state))) {
      findings.push(finding('ROUTE_UNREACHABLE_NOT_DELEGATED', 'reject', `開けない経路は開ける席に回して委託の指示ID（YYYYMMDD-HHMM-…）を書く（${name}）`));
    }
  }
  const pending = table.rows.filter(row => /^委託/u.test(row.state) && INSTRUCTION_ID_RE.test(row.text)
    && (!row.result.trim() || PENDING_RESULT_RE.test(row.result)));
  if (pending.length && RECOMMEND_RE.test(body)) {
    findings.push(finding('ROUTE_DELEGATED_PENDING', 'warn', `委託した経路（${pending.map(row => row.route).join('、')}）の返答が無いまま推奨を出している。提示の先頭に「未確認の経路あり」と出す`, { routes: pending.map(row => row.route) }));
  }
  return { applies: true, ok: findings.every(row => row.level !== 'reject'), constraintKinds, findings, table: { constraint, premise, rows: table.rows } };
}

// ---- 【経路表】のテンプレート ----
export function ROUTE_TABLE_TEMPLATE(kind, to, strength = loadRouteStrength()) {
  const def = strength?.kinds?.[kind];
  if (!def) return null;
  const where = to ? `・届け先 ${to}` : '';
  const lines = [
    `【経路表】最重要制約: （1行で。例: ${def.example}${where}）／前提: 普段の経路=Amazon（web23@ 注文済みメール直近60日63件）・Prime=未確認`,
    '| 経路 | 強さ（制約に対して） | 状態 | 結果 |',
    '|---|---|---|---|',
  ];
  const routes = [...(def.routes || [])].sort((a, b) => Number(Boolean(b.required)) - Number(Boolean(a.required)));
  for (const route of routes) lines.push(`| ${route.name}${route.required ? '（※必須）' : ''} | ${def.strengthPrefix}${route.strength} |  |  |`);
  lines.push('状態は3つだけ: 見た（結果を書く）／委託: 指示ID YYYYMMDD-HHMM-…（開けないので開ける席に回した）／対象外: 金さん「原文の引用」（日時）。「既定・いつも・開けない・503」は対象外の理由にならない。');
  for (const route of routes.filter(route => route.required)) {
    const open = (route.reachableBy || []).filter(entry => entry.who && entry.who !== '未確認')
      .map(entry => `${entry.who}＝${entry.what || ''}（${entry.ref}）`).join('・');
    const closed = (route.unreachableBy || []).map(entry => `${entry.who}からは開けない（${entry.ref}）`).join('・');
    if (open || closed) lines.push(`${route.name}: ${[open, closed].filter(Boolean).join('。')}${closed ? ' → 開けない席のときは委託: 指示ID を書く。' : ''}`);
  }
  return lines.join('\n');
}

export function formatRouteCoverageFindings(findings = []) {
  const fixes = {
    ROUTE_NO_TABLE: '直し方: node tools/route-coverage.mjs --template --constraint <種類> で【経路表】を出し、必須経路を埋める。',
    ROUTE_NO_CONSTRAINT: '直し方: 見出しに最重要制約（着日・場所・金額）を1行で書く。',
    ROUTE_STRONG_MISSING: '直し方: 欠けた必須経路の行を足す。開けない経路は開ける席への委託（指示ID）か、金さんの原文つき対象外にする。',
    ROUTE_EXCLUDED_NO_QUOTE: '直し方: 対象外は金さんの原文「」と日時を書く。「既定・いつも・開けない・503」は理由にならない。',
    ROUTE_UNREACHABLE_NOT_DELEGATED: '直し方: 開けない経路は開ける席に回し、委託の指示ID（YYYYMMDD-HHMM-…）を書く。',
    ROUTE_THIN_NOT_WIDENED: '直し方: 置き換える前に、まだ見ていない強い経路を見てから候補を出す。',
    ROUTE_DELEGATED_PENDING: '直し方: 委託の返答が無いまま出すときは、提示の先頭に「未確認の経路あり」と出す。',
    ROUTE_NO_PREMISE: '直し方: 前提（普段の経路・会員の有無）を見出しに書く。',
  };
  return ['経路網羅チェック: 差し戻し・警告', ...findings.flatMap(row => [`- ${row.code} [${row.level}]: ${row.message}`, fixes[row.code] || '直し方: 【経路表】の書式を確認する。']), 'node tools/route-coverage.mjs --template --constraint <next-day|cheapest|print-same-day>'].join('\n');
}
