import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { extractOriginalSpec, sameSpec, constraintStale, validOrigin, checkOrderSpec, parseSpecBlock } from './order-spec-check.mjs';

const vendors = [...new Set(Object.values(JSON.parse(fs.readFileSync(new URL('../../config/vendor-shortlist.json', import.meta.url), 'utf8'))).flat().map(row => row.name))];
export function ledgerPath(reports, key) {
  if (!/^[\p{L}\p{N}_-]+$/u.test(key || '') || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu.test(key)) throw new Error('--key は文字・数字・ハイフン・アンダースコアで指定してください');
  return path.join(reports, 'order-spec', `${key}.json`);
}
export function readLedger(reports, key) { return JSON.parse(fs.readFileSync(ledgerPath(reports, key), 'utf8')); }
export function writeLedger(reports, ledger) {
  const file = ledgerPath(reports, ledger.key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2) + '\n', 'utf8'); fs.renameSync(tmp, file); }
  finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
}
export function refreshState(ledger) {
  ledger.state = ledger.items.some(row => row.status === 'revalidate' || row.priceStatus === 'revalidate') ? 'revalidate_required'
    : ledger.items.some(row => row.status === 'pending' || row.origin === '判断待ち') ? 'pending' : 'ok';
  return ledger;
}
export function initLedger(key, text, { item, ref = '', now = new Date() } = {}) {
  const original = extractOriginalSpec(text, undefined, { item });
  if (!Object.keys(original.attrs).length) throw new Error('元の指示から仕様を抽出できません。--item と原文を確認してください');
  return { key, original: { ref, quote: original.raw, attrs: original.attrs }, conditions: {},
    items: Object.entries(original.attrs).map(([attr, spec]) => ({ attr, value: spec.value, origin: '原指示', constraintId: null, evidence: '', status: 'ok' })),
    constraints: [], events: [{ at: new Date(now).toISOString(), type: 'init', ref }], state: 'ok' };
}

export function rerouteLedger(ledger, changes, now = new Date()) {
  const before = { ...ledger.conditions };
  const changed = Object.keys(changes).filter(key => changes[key] !== before[key]);
  if (!changed.length) return false;
  Object.assign(ledger.conditions, changes);
  for (const row of ledger.items) {
    row.priceStatus = 'revalidate';
    const constraint = ledger.constraints.find(entry => entry.id === row.constraintId);
    if (row.origin.startsWith('代替:') && (!constraint || changed.some(key => constraint[key] != null && constraint[key] !== ledger.conditions[key]))) row.status = 'revalidate';
  }
  ledger.events.push({ at: new Date(now).toISOString(), type: 'reroute', before, after: { ...ledger.conditions }, changed });
  refreshState(ledger);
  return true;
}
export function rerouteMessage(ledger) {
  const alternatives = ledger.items.filter(row => row.status === 'revalidate');
  return [alternatives.length ? '差し戻し：旧条件で決まった代替仕様が残っています' : '差し戻し：新条件で価格の取り直しが必要です',
    ...alternatives.map(row => {
      const constraint = ledger.constraints.find(entry => entry.id === row.constraintId);
      return `${row.attr}：元の指示の値=${ledger.original.attrs[row.attr]?.value || '元の指示に無い'}／いまの値=${row.value}／制約=${row.constraintId}（${constraint?.vendor || '不明'}・上限${constraint?.cap ?? '不明'}円）`;
    }),
    `価格の取り直し：${ledger.items.filter(row => row.priceStatus === 'revalidate').map(row => row.attr).join('、')}`,
    ...ledger.items.filter(row => row.origin === '判断待ち').map(row => `判断待ち：${row.attr}=${row.value}`),
  ].join('\n');
}

export function revalidateLedger(ledger, { attr, quote, decision, constraint: id, reason }, now = new Date()) {
  const row = ledger.items.find(entry => entry.attr === attr);
  if (!row || !quote?.trim() || !/\d[\d,]*\s*円/u.test(quote)) throw new Error('既存の --attr と新条件での金額を含む --quote が必要です');
  if (!['revert', 'keep'].includes(decision)) throw new Error('--decision revert|keep が必要です');
  if (decision === 'revert') {
    const expected = ledger.original.attrs[attr];
    if (!expected) throw new Error('元の指示に無い項目は revert できません。決定記録を付けてください');
    const quoted = extractOriginalSpec(quote).attrs;
    if (quoted[attr] && !sameSpec(attr, expected, quoted[attr].value)) throw new Error('見積の仕様が元の指示と違います。元の値の価格を取り直してください');
    row.value = quoted[attr]?.value || expected.value;
    if (attr === '用紙' && quoted.用紙厚) row.value += quoted.用紙厚.value;
    row.origin = '原指示'; row.constraintId = null; row.evidence = quote;
  } else {
    const constraint = ledger.constraints.find(entry => entry.id === id);
    if (!constraint || !constraint.vendor || constraint.cap == null || constraintStale(constraint, ledger.conditions, now)) throw new Error('keep には新条件の業者・上限・締切で成り立つ新しい制約が必要です');
    if (!reason?.trim() && !constraint.text?.trim()) throw new Error('keep の理由を --reason または制約の内容に書いてください');
    row.origin = `代替:${id}`; row.constraintId = id; row.evidence = reason || constraint.text;
  }
  row.status = 'ok';
  // 1台帳は1品目。見積はその品目の価格を更新し、他の代替仕様の再検証は残す。
  for (const entry of ledger.items) entry.priceStatus = 'ok';
  ledger.events.push({ at: new Date(now).toISOString(), type: 'revalidate', attr, quote, decision, constraintId: id || null, reason: reason || '', conditions: { ...ledger.conditions }, pricedAttrs: ledger.items.map(entry => entry.attr) });
  refreshState(ledger);
}

export function setSpecItem(ledger, { attr, value, origin, evidence = '' }) {
  if (!attr || !value || !validOrigin(origin)) throw new Error('--attr、--value と有効な --origin が必要です');
  const existing = ledger.items.find(row => row.attr === attr);
  const update = { attr, value, origin, evidence, constraintId: origin.startsWith('代替:') ? origin.slice(3) : null,
    status: existing?.status === 'revalidate' ? 'revalidate' : origin === '判断待ち' ? 'pending' : 'ok' };
  if (existing) Object.assign(existing, update); else ledger.items.push(update);
  refreshState(ledger);
}

export function checkOrderSpecInReports(text, { reports, now = new Date(), routeOnly = false } = {}) {
  const dir = reports && path.join(reports, 'order-spec');
  const ref = parseSpecBlock(text).originalRef.ref;
  const ledgers = dir && fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name.endsWith('.json')).map(name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))) : [];
  const matched = ledgers.filter(ledger => (ref && ref === ledger.original.ref)
    || new RegExp(`(^|[^\\p{L}\\p{N}_-])${ledger.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}_-])`, 'u').test(text));
  const result = routeOnly
    ? { ok: true, applies: false, findings: [] }
    : checkOrderSpec(text, { ledger: matched.length === 1 ? matched[0] : undefined, now, strictAsk: true });
  const switched = vendors.find(vendor => String(text).split(/[。\n]/u).some(line => line.includes(vendor)
    && new RegExp(`${vendor}(?:への?|に|で)\\s*(?:切り替え|切替|変更|乗り換え)|(?:切替先|変更先|乗り換え先)[:：]\\s*${vendor}`, 'u').test(line)
    && !/切り替えない|切替しない|変更しない|乗り換えない/u.test(line)));
  for (const ledger of matched) if (switched && ledger.conditions.vendor && switched !== ledger.conditions.vendor) result.findings.push({ code: 'SPEC_ROUTE_CHANGED', severity: 'reject', item: ledger.key,
    message: `${ledger.key} は${ledger.conditions.vendor}の台帳ですが、${switched}への経路変更が提示されています。--reroute --key ${ledger.key} --vendor ${switched} の後に仕様と価格を再検証してください` });
  result.ok = result.findings.every(row => row.severity !== 'reject');
  if (result.findings.length) result.applies = true;
  return result;
}
