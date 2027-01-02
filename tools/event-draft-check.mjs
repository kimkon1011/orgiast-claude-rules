#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';

export function parseDrafts(text) {
  const drafts = [];
  let draft;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const header = /^【下書き([A-Za-z0-9]+)】(.*)/.exec(line);
    if (header) {
      const fields = {};
      for (const part of header[2].split('／')) {
        const field = /^\s*(宛先|CC|送る条件|出典)\s*[:：](.*)$/i.exec(part);
        if (field) fields[field[1].toUpperCase()] = field[2].trim();
      }
      draft = { id: header[1], fields, lines: [], closed: false };
      drafts.push(draft);
    } else if (draft && line.trim() === '【ここまで】') {
      draft.closed = true;
      draft = undefined;
    } else if (draft) {
      draft.lines.push(line);
    }
  }
  return drafts;
}

export function parsePromises(text) {
  const items = new Map();
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const match = /^([A-Za-z0-9]+)\s*[:：](.*)$/.exec(line.trim());
    const words = match?.[2].split('|').map(word => word.trim());
    if (!words || words.includes('')) throw new Error('約束リストの形式が不正です（' + (i + 1) + '行目）');
    const id = match[1];
    if (!items.has(id)) items.set(id, []);
    items.get(id).push(words);
  }
  return items;
}

function validDate(iso) {
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso;
}

function checkDates(text, today, year, error) {
  const pattern = /(?<!\d)(?:(\d{4})年)?(?:(\d{1,2})月(\d{1,2})日|(\d{1,2})\/(\d{1,2}))[（(]([日月火水木金土])[）)]/g;
  for (const [raw, explicit, m, d, sm, sd, weekday] of text.matchAll(pattern)) {
    const md = (m ?? sm).padStart(2, '0') + '-' + (d ?? sd).padStart(2, '0');
    const inferred = Number(today.slice(0, 4)) + (md < today.slice(5) ? 1 : 0);
    const iso = (explicit ?? year ?? inferred) + '-' + md;
    if (!validDate(iso)) {
      error(raw + 'は存在しない日付（' + iso + '）');
      continue;
    }
    const actual = '日月火水木金土'[new Date(iso).getUTCDay()];
    if (actual !== weekday) error(raw + 'は曜日が違う（' + iso + ' は' + actual + '）');
  }
}

function amounts(text, pattern) {
  return Array.from(text.matchAll(pattern), match => BigInt(match[1].replaceAll(',', '')));
}

function checkMoney(text, body, error) {
  const net = amounts(text, /税別[ \t　]*([\d,]+)円/g);
  const gross = amounts(text, /税込[ \t　]*([\d,]+)円/g);
  // 複数の見積は出現順に対応させ、円単位の丸めは整数で行う。
  for (let i = 0; i < Math.min(net.length, gross.length); i++) {
    const scaled = net[i] * 11n;
    if (gross[i] !== scaled / 10n && gross[i] !== (scaled + 5n) / 10n) {
      error('税別' + net[i] + '円と税込' + gross[i] + '円が一致しません（税率10%）');
    }
  }
  const match = body.match(/合計.{0,10}?税別[ \t　]*([\d,]+)円/);
  if (!match) return;
  const total = BigInt(match[1].replaceAll(',', ''));
  const parts = [];
  const lines = body.slice(match.index).split(/\r?\n/);
  for (const line of lines.slice(1)) {
    if (parts.length && /^\s*(?:$|■)/.test(line)) break;
    parts.push(...amounts(line, /[:：][ \t　]*([\d,]+)円[ \t　]*$/g));
  }
  const sum = parts.reduce((a, b) => a + b, 0n);
  if (parts.length >= 2 && sum !== total) error('内訳の合計' + sum + '円と税別' + total + '円が一致しません');
}

export function checkDrafts(text, options = {}) {
  const { only, year, requireCc, requireSource, promised = new Map(), today = new Date().toLocaleDateString('sv-SE') } = options;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !validDate(today)) throw new Error('--today は実在する YYYY-MM-DD を指定してください');
  if (year !== undefined && !/^[1-9]\d{3}$/.test(year)) throw new Error('--year は西暦4桁です');
  const drafts = parseDrafts(text).filter(draft => only === undefined || draft.id === only);
  if (!drafts.length) throw new Error('対象の下書きがありません' + (only ? '（ID ' + only + '）' : ''));
  const errors = [];
  const warns = [];
  for (const { id, fields, lines, closed } of drafts) {
    const error = message => errors.push({ id, message });
    if (!closed) error('【ここまで】がありません');
    for (const key of ['宛先', '送る条件']) {
      if (!fields[key]) error('見出しに' + key + 'がありません');
    }
    if (/同左|同上|同前|上に同じ|前に同じ/.test(fields.送る条件 ?? '')) {
      error('送る条件が相対の書き方（同左など）です。条件をそのまま書いてください');
    }
    if (!fields.出典) {
      const message = '見出しに出典（宛先アドレスをどこで知ったか）がありません';
      if (requireSource) error(message);
      else warns.push({ id, message });
    }
    const cc = (fields.CC ?? '').toLowerCase().split(/[,、，;\s<>]+/);
    if (requireCc && !cc.includes(requireCc.toLowerCase())) error('CCに ' + requireCc + ' がありません');
    const subject = /^件名\s*[:：](.*)$/.exec(lines[0] ?? '');
    if (!subject?.[1].trim()) error('見出し直後に件名がありません');
    const body = lines.slice(subject ? 1 : 0).join('\n');
    const content = lines.join('\n');
    checkDates(content, today, year, error);
    checkMoney(content, body, error);
    for (const word of ['○○', '〇〇', 'XX', 'ＸＸ', 'TBD', '未確認', '要確認', '【要', '{{']) {
      if (body.includes(word)) error('伏せ字・未確定語: ' + word);
    }
    if (body.includes('拝啓') && !body.includes('敬具')) warns.push({ id, message: '拝啓に対する敬具がありません' });
    const isLine = /^LINE/i.test(fields.宛先 ?? '');
    if (!isLine && !body.includes('株式会社オージャスト')) error('本文に署名（株式会社オージャスト）がありません');
    for (const words of promised.get(id) ?? []) {
      if (!words.some(word => body.includes(word))) error('未記載の約束: ' + words.join('|'));
    }
  }
  return { drafts: drafts.length, errors, warns };
}

export function main(args) {
  const string = { type: 'string' };
  const { values } = parseArgs({ args, options: {
    file: string, year: string, today: string, promised: string, only: string,
    'require-cc': string, 'require-source': { type: 'boolean' }, json: { type: 'boolean' },
  } });
  if (!values.file || Object.values(values).some(v => typeof v === 'string' && !v.trim())) {
    throw new Error('--file と各オプションの値を指定してください');
  }
  const result = checkDrafts(readFileSync(values.file, 'utf8'), {
    ...values, requireCc: values['require-cc'], requireSource: values['require-source'],
    promised: values.promised ? parsePromises(readFileSync(values.promised, 'utf8')) : undefined,
  });
  if (values.json) console.log(JSON.stringify(result));
  else {
    for (const [level, issues] of [['error', result.errors], ['warn', result.warns]]) {
      for (const { id, message } of issues) console.log('[' + level + '] 下書き' + id + ': ' + message);
    }
    if (!result.errors.length && !result.warns.length) console.log('下書き' + result.drafts + '件を点検し、指摘はありません。');
  }
  return result.errors.length ? 1 : 0;
}

if (isEntry(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
