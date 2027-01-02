#!/usr/bin/env node
// node tools/sales-source-status.mjs [--json] [--check] [--deal <語>]
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { loadSalesCredentials } from './sales-deals-read.mjs';

const sources = JSON.parse(readFileSync(new URL('../config/sales-source-map.json', import.meta.url), 'utf8'));
const HOUR = 3600000;
const LIMIT = 5;

// 検索には本文も使うが、出力には識別と状態の確認に必要な列だけを返す。
const searches = [
  { table: 'proni_leads', fields: ['raw_text'], select: 'case_no,status,scraped_at', order: 'scraped_at' },
  { table: 'deals', fields: ['deal_title', 'deal_content', 'memo', 'deal_code'], select: 'deal_no,status,system_of_record,updated_at', order: 'updated_at' },
  { table: 'channel_messages', fields: ['subject', 'body'], select: 'id,channel,received_at,created_at', order: 'created_at' },
];

function reader({ url, key }, fetchImpl) {
  return async (table, params, count = false) => {
    if (!url || !key) throw new Error('資格情報不足');
    const target = new URL('/rest/v1/' + table, url);
    target.search = new URLSearchParams(params);
    const response = await fetchImpl(target, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: {
        apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json',
        ...(count && { Prefer: 'count=exact' }),
      },
    });
    if (!response.ok) {
      // エラー本文には検索語や内部情報が含まれ得るため表示しない。
      const error = new Error('HTTP ' + response.status);
      if (response.status === 500) error.timeout = (await response.json().catch(() => null))?.code === '57014';
      throw error;
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('応答形式不正');
    const total = response.headers?.get('content-range')?.match(/\/(\d+)$/);
    return { rows, count: total ? Number(total[1]) : null };
  };
}

function jst(ms) {
  return new Date(ms + 9 * HOUR).toISOString().slice(0, 19).replace('T', ' ') + ' JST';
}

async function latestRow({ table, filters, timestamp, maxHours }, read, now) {
  const params = { ...filters, select: timestamp, order: timestamp + '.desc.nullslast', limit: 1 };
  try {
    return await read(table, params, true);
  } catch (error) {
    if (!error.timeout) throw error;
    // 全件集計が重い場合も、直近に行があれば最新時刻は確定できる。部分件数は返さない。
    const since = new Date(now - 2 * maxHours * HOUR).toISOString();
    const { rows } = await read(table, { ...params, [timestamp]: 'gte.' + since });
    return { rows, count: null };
  }
}

async function measure(source, read, now) {
  const { id, name, table, timestamp, primary, maxHours } = source;
  const base = { id, name, primary, maxHours: maxHours ?? null, latestJst: null, ageHours: null, count: null };
  if (!table) return { ...base, status: '取り込み対象外', note: '専用の鮮度情報は営業アプリに無い。' + primary + ' を直接見ること' };
  try {
    const { rows, count } = await latestRow(source, read, now);
    const value = rows[0]?.[timestamp];
    const latest = Date.parse(value);
    if (typeof value !== 'string' || !Number.isFinite(latest) || latest > now) {
      return { ...base, count, status: '取得失敗', note: '有効な取得時刻なし。一次情報を直接見ること：' + primary };
    }
    const ageHours = (now - latest) / HOUR;
    const stale = ageHours > maxHours;
    return {
      ...base, count, latestJst: jst(latest), ageHours: Number(ageHours.toFixed(2)),
      status: stale ? '上限超過' : '鮮度内',
      ...(stale && { note: '古い：一次情報（' + primary + '）を直接見ること' }),
    };
  } catch {
    return { ...base, status: '取得失敗', note: '一次情報を直接見ること：' + primary };
  }
}

// PostgREST の or 式と正規表現の両方で入力をリテラルとして扱う。
function searchParams(spec, word) {
  const pattern = JSON.stringify(word.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'));
  return {
    select: spec.select, order: spec.order + '.desc.nullslast', limit: LIMIT,
    or: '(' + spec.fields.map(field => field + '.imatch.' + pattern).join(',') + ')',
  };
}

// 本文の全期間検索が DB の statement_timeout に達した場合だけ期間を二分する。
// created_at は NOT NULL。区間を半開にし、新しい側で5件揃えば古い側は読まない。
async function searchMessages(read, params, start, end, split = false) {
  if (split) {
    const mid = Math.floor((start + end) / 2);
    const recent = await searchMessages(read, params, mid, end);
    if (recent.length >= LIMIT) return recent;
    return recent.concat(await searchMessages(read, params, start, mid)).slice(0, LIMIT);
  }
  const range = {
    created_at: 'gte.' + new Date(start).toISOString(),
    and: '(created_at.lt.' + new Date(end).toISOString() + ')',
  };
  try {
    return (await read('channel_messages', { ...params, ...range })).rows;
  } catch (error) {
    if (!error.timeout || end - start <= 24 * HOUR) throw error;
    return searchMessages(read, params, start, end, true);
  }
}

async function searchRows(spec, word, read, now) {
  const params = searchParams(spec, word);
  try {
    return (await read(spec.table, params)).rows;
  } catch (error) {
    if (spec.table !== 'channel_messages' || !error.timeout) throw error;
    const { rows } = await read(spec.table, { select: 'created_at', order: 'created_at.asc', limit: 1 });
    const start = Date.parse(rows[0]?.created_at);
    if (!Number.isFinite(start) || start > now) throw error;
    return searchMessages(read, params, start, now + 1, true);
  }
}

function matchesSource(source, table, row) {
  return source.table === table && Object.entries(source.filters).every(([key, filter]) => {
    if (filter.startsWith('eq.')) return row[key] === filter.slice(3);
    if (filter.startsWith('ilike.') && filter.endsWith('*')) {
      return row[key]?.toLowerCase().startsWith(filter.slice(6, -1).toLowerCase());
    }
    return false;
  });
}

async function findDeals(word, read, now, statuses) {
  const results = await Promise.all(searches.map(async spec => {
    try {
      const rows = await searchRows(spec, word, read, now);
      const hits = rows.slice(0, LIMIT).map(row => {
        const index = sources.findIndex(source => matchesSource(source, spec.table, row));
        const source = statuses[index] ?? { status: '取得失敗', note: '情報源を特定できません' };
        return { table: spec.table, row, source };
      });
      return { hits };
    } catch {
      return { hits: [], failed: spec.table };
    }
  }));
  const hits = results.flatMap(result => result.hits);
  const failed = results.map(result => result.failed).filter(Boolean);
  const result = { hits, failed };
  if (failed.length) result.message = '検索の取得失敗：' + failed.join('、');
  else if (!hits.length) result.message = '営業アプリに無い';
  if (result.message) result.primary = sources.map(source => source.primary);
  return result;
}

function format({ sources, deal }) {
  const lines = ['情報源 | 最終取得時刻（JST） | 経過時間 | 上限 | 件数 | 状態'];
  const hours = value => value == null ? '—' : value + '時間';
  for (const s of sources) {
    lines.push([s.name, s.latestJst ?? '—', hours(s.ageHours), hours(s.maxHours), s.count ?? '—', s.status, s.note].filter(v => v != null).join(' | '));
  }
  if (deal) {
    lines.push('', '案件検索（各テーブル最大5件）');
    for (const { table, row, source } of deal.hits) {
      lines.push([table, JSON.stringify(row), source.name, source.latestJst, source.status, source.note].filter(Boolean).join(' | '));
    }
    if (deal.message) lines.push(deal.message, '一次情報：' + deal.primary.join('、'));
  }
  return lines.join('\n');
}

export async function runSalesSourceStatus(args, {
  env = process.env, home, fetchImpl = fetch, stdout = console.log, now = new Date(),
} = {}) {
  const { values } = parseArgs({ args, options: { json: { type: 'boolean' }, check: { type: 'boolean' }, deal: { type: 'string' } } });
  if (values.deal !== undefined && !values.deal.trim()) throw new Error('検索語が空です');
  const credentials = loadSalesCredentials(env, home);
  const read = reader(credentials, fetchImpl);
  const statuses = await Promise.all(sources.map(source => measure(source, read, now.getTime())));
  const result = { sources: statuses };
  if (values.deal) result.deal = await findDeals(values.deal.trim(), read, now.getTime(), statuses);
  stdout(values.json ? JSON.stringify(result, null, 2) : format(result));
  const unhealthy = statuses.some(s => s.status === '上限超過' || s.status === '取得失敗');
  const failed = result.deal?.failed.length || result.deal?.hits.some(hit => hit.source.status === '取得失敗');
  return !credentials.url || !credentials.key || (values.check && (unhealthy || failed)) ? 2 : 0;
}

if (isEntry(import.meta.url)) {
  runSalesSourceStatus(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(() => {
    console.error('使い方: node tools/sales-source-status.mjs [--json] [--check] [--deal <語>]');
    process.exitCode = 1;
  });
}
