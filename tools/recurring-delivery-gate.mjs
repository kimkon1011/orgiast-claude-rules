#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { check, destinationId, readLedger, validateEntry, weeklyStartForms } from './recurring-delivery-coverage.mjs';

const recurring = /毎月|毎週|毎日|毎年|毎朝|毎営業日|毎回|月次|週次|定期的に|定期便|定期ジョブ|今後は|これからは/;
const material = /月分|週分|前月|前週|前日|当月|明細|資料|データ|ファイル|レポート|報告書|PDF|請求書|一覧|議事録|集計|書類/i;
const action = /(?:入れ(?:る|ます)|置(?:く|きます)|送(?:る|ります)|届け(?:る|ます)|(?:お送り|お入れ|お届け|共有|追加|格納|アップロード|配信|提出|報告)(?:する|します))(?:ようにし(?:た|ました|ます))?(?:よ|ね)?(?=$|[。！!、,\s」（(])/;

const entities = { nbsp: ' ', amp: '&', lt: '<', gt: '>' };

function plainText(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?[a-z][\w:-]*(?:"[^"]*"|'[^']*'|[^'">])*>/gi,
      tag => /^<(?:br\b|\/(?:p|li|div)\b)/i.test(tag) ? '\n' : '')
    .replace(/&(nbsp|amp|lt|gt);/g, (_, name) => entities[name]);
}

export function declaresRecurringDelivery(text) {
  return hasDeclaration(plainText(text));
}

function hasDeclaration(text) {
  // 疑問符を残し、別の文の動作とは結び付けない。
  return text.split(/(?<=[。！？!])|[\r\n]/).some(sentence =>
    !/[？?]\s*$/.test(sentence) && recurring.test(sentence) && material.test(sentence) &&
    (action.test(sentence) || /(?:入れ|置き|送り|届け)[、,，]/.test(sentence)));
}

function targetKey(kind, id) {
  return kind === 'mail' ? 'mail:' + id.toLowerCase() : 'drive-folder:' + id;
}

// URL中のID、ラベル付きID、単独のIDを完全一致で照合する。
function targets(text, entries) {
  const keys = new Set();
  for (const [address] of text.matchAll(/[\w.+%-]+@[\w-]+(?:\.[\w-]+)+/g)) keys.add(targetKey('mail', address));
  for (const [, id] of text.matchAll(/(?:\/folders\/|[?&]id=|folderId["'：:=\s]+|フォルダID[：:=\s]*)([\w-]+)/gi)) {
    keys.add(targetKey('drive-folder', id));
  }
  const tokens = new Set(text.match(/[\w-]+/g));
  for (const e of entries) {
    const d = e?.destination;
    if (d?.kind === 'drive-folder' && tokens.has(d.folderId)) keys.add(targetKey(d.kind, d.folderId));
  }
  return [...keys];
}

function selectDeliveries(text, { entries }, deliveryIds) {
  const selected = new Set();
  for (const id of deliveryIds) {
    const entry = entries.find(e => e?.id === id);
    if (!entry) return { ok: false, reason: '台帳に未登録のIDです: ' + id };
    selected.add(entry);
  }
  // IDを指定しても本文中の別の届け先は省略しない。
  for (const target of targets(text, entries)) {
    const found = entries.filter(e => !validateEntry(e).length && targetKey(e.destination.kind, destinationId(e.destination)) === target);
    if (!found.length) return { ok: false, reason: target + ' の有効な登録がありません' };
    for (const entry of found) selected.add(entry);
  }
  if (!selected.size) return { ok: false, reason: '届け先のフォルダIDまたはメールアドレスを特定できません' };
  for (const entry of selected) {
    const errors = validateEntry(entry);
    if (errors.length) return { ok: false, reason: entry.id + ' ' + errors.join('、') };
    if (entries.filter(e => e?.id === entry.id).length !== 1) return { ok: false, reason: entry.id + ' が重複しています' };
  }
  return { entries: [...selected] };
}

function mentionsDate(text, date) {
  const [year, month, day] = date.split('-').map(Number);
  if (new RegExp('(?<!\\d)' + date + '(?!\\d)').test(text)) return true;
  const dates = /(?<!\d)(?:(\d{4})[年/])?(\d{1,2})(月|\/)(\d{1,2})(?!\d)(日?)/g;
  for (const [, y, m, separator, d, suffix] of text.matchAll(dates)) {
    if (separator === '月' && !suffix) continue;
    if ((!y || +y === year) && +m === month && +d === day) return true;
  }
  return false;
}

function mentionsStart(text, entry) {
  const { period, coverageStart: start } = entry;
  if (period === 'yearly') return new RegExp('(?<!\\d)' + start + '年').test(text);
  if (period === 'monthly') {
    if (new RegExp('(?<!\\d)' + start + '(?!\\d)').test(text)) return true;
    const [year, month] = start.split('-').map(Number);
    for (const [, y, m] of text.matchAll(/(?<!\d)(?:(\d{4})年)?(\d{1,2})月/g)) {
      if ((!y || +y === year) && +m === month) return true;
    }
    return false;
  }
  if (period === 'daily') return mentionsDate(text, start);
  const { week, dates } = weeklyStartForms(entry);
  return new RegExp('(?<!\\d)' + week + '(?!\\d)').test(text) || [...dates].some(date => mentionsDate(text, date));
}

function measuredVerdict(entries, gaps, body) {
  for (const { id } of entries) {
    const gap = gaps.find(g => g.id === id);
    if (gap?.ok !== true || gap.missing?.length) {
      return { ok: false, reason: id + ' ' + (gap?.error || gap?.missing?.join(', ') || '網羅性未確認') };
    }
  }
  const text = body.replace(/[０-９]/g, digit => digit.normalize('NFKC'));
  for (const entry of entries) {
    if (!mentionsStart(text, entry)) {
      const example = { monthly: '◯年◯月分から', weekly: '◯月◯日から', daily: '◯月◯日から', yearly: '◯年から' };
      return { ok: false, reason: entry.id + ' の起点（' + entry.coverageStart + '）が本文に無い。「' + example[entry.period] + '」のように書く' };
    }
  }
  return { ok: true };
}

export function gateVerdict(text, ledger, gaps, deliveryIds = []) {
  const body = plainText(text);
  if (!hasDeclaration(body)) return { ok: true };
  const selected = selectDeliveries(text, ledger, deliveryIds);
  return selected.ok === false ? selected : measuredVerdict(selected.entries, gaps, body);
}

export async function runGate(text, options = {}) {
  const body = plainText(text);
  if (!hasDeclaration(body)) return { ok: true };
  const selected = selectDeliveries(text, options.ledger ?? readLedger(), options.deliveryIds ?? []);
  if (selected.ok === false) return selected;
  const gaps = await check({ ledger: selected, now: options.now }, options);
  return measuredVerdict(selected.entries, gaps, body);
}

if (isEntry(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { file: { type: 'string' }, delivery: { type: 'string', multiple: true } } });
    if (!values.file) throw Error('--file に報告文を指定してください');
    const verdict = await runGate(readFileSync(values.file, 'utf8'), { deliveryIds: values.delivery });
    if (!verdict.ok) throw Error(verdict.reason);
    console.log('[recurring-delivery] 合格');
  } catch (error) {
    console.error('[recurring-delivery] 報告を保留: ' + error.message);
    console.error('台帳へ coverageStart つきで登録し、check を合格させてから報告すること。');
    console.error('config/recurring-delivery.json に id・what・purpose・acceptance（status・evidence・checkedAt）・recipient・destination・period・coverageStart・startBasis（kind・evidence・checkedAt）・owner・source と、指定された期間があれば requiredPeriods を記入してください。');
    console.error('node tools/recurring-delivery-coverage.mjs validate');
    console.error('node tools/recurring-delivery-coverage.mjs check');
    process.exitCode = 2;
  }
}
