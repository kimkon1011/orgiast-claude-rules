#!/usr/bin/env node
import { isEntry } from './is-entry.mjs';

const TRACKING_URL = 'https://k2k.sagawa-exp.co.jp/p/web/okurijosearch.do';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

function decodeEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
    .replace(/&(nbsp|amp|lt|gt|quot|apos);/gi, (_, name) => ({
      nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
    })[name.toLowerCase()]);
}

function cleanText(value) {
  return decodeEntities(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--([\s\S]*?)-->/g, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\t\r ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function tableRows(html) {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(([, row]) =>
    [...row.matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)].map(([, cell]) => cleanText(cell)),
  );
}

function valueForLabel(rows, label) {
  const row = rows.find(cells => cells[0]?.includes(label));
  return row?.[1] || null;
}

function officeOnly(value) {
  return value?.match(/([^\s]+営業所)/)?.[1] || value || null;
}

function emptyResult(error) {
  return {
    okurijoNo: null,
    ok: false,
    status: null,
    statusDetail: null,
    scheduledDeliveryDate: null,
    shippedDate: null,
    pickupOffice: null,
    deliveryOffice: null,
    packageCount: null,
    history: [],
    error,
  };
}

function pageError(source, text) {
  const pattern = /(?:該当|登録されておりません|見つかりません|確認できません|正しく入力)/;
  const blocks = [...source.matchAll(/<(?:p|div|td|li)\b[^>]*>([\s\S]*?)<\/(?:p|div|td|li)>/gi)]
    .map(([, block]) => cleanText(block))
    .filter(value => pattern.test(value))
    .sort((a, b) => a.length - b.length);
  return blocks[0] || text.split('\n').find(line => pattern.test(line)) || null;
}

export function normalizeOkurijoNo(value) {
  const normalized = String(value ?? '').replace(/[\s-]/g, '');
  return /^\d{12}$/.test(normalized) ? normalized : null;
}

export function parseSagawaHtml(html) {
  const source = String(html ?? '');
  const text = cleanText(source);
  const rows = tableRows(source);
  const okurijoNo = valueForLabel(rows, 'お問い合せ送り状No.')
    || text.match(/お問い合せ送り状No\.[^0-9]*(\d{12})/)?.[1]
    || null;

  const errorLine = pageError(source, text);
  if (!okurijoNo) return emptyResult(errorLine || '送り状情報を取得できませんでした。');

  const stateMatch = source.match(/<span\b[^>]*class=["'][^"']*\bstate\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  const status = stateMatch ? cleanText(stateMatch[1]) : null;
  const detailMatch = source.match(/<tr\b[^>]*>\s*<td\b[^>]*colspan=["']?3["']?[^>]*>([\s\S]*?)<dl\b/i);
  const scheduledMatch = text.match(/配達予定日\s*：?\s*([^\n\s]+)/);
  const history = rows
    .filter(cells => cells.length >= 3 && /^\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}$/.test(cells[1]))
    .map(cells => ({
      status: cells[0].replace(/^[↓⇒→]+/, '').trim() || null,
      datetime: cells[1],
      office: cells[2] || null,
    }));

  return {
    okurijoNo,
    ok: true,
    status,
    statusDetail: detailMatch ? cleanText(detailMatch[1]).split('\n')[0] || null : null,
    scheduledDeliveryDate: scheduledMatch?.[1] || null,
    shippedDate: valueForLabel(rows, '出荷日'),
    pickupOffice: officeOnly(valueForLabel(rows, '集荷に関するお問い合せ')),
    deliveryOffice: officeOnly(valueForLabel(rows, '配達に関するお問い合せ')),
    packageCount: valueForLabel(rows, 'お荷物個数'),
    history,
  };
}

export async function fetchSagawaTracking(okurijoNo, { fetchImpl = fetch, timeoutMs = 20_000 } = {}) {
  const fetchedAt = new Date().toISOString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${TRACKING_URL}?okurijoNo=${encodeURIComponent(okurijoNo)}`;
    const response = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'ja,en;q=0.9' },
      signal: controller.signal,
    });
    if (!response.ok) return { ...emptyResult(`HTTP ${response.status} ${response.statusText}`.trim()), okurijoNo, fetchedAt };
    return { ...parseSagawaHtml(await response.text()), okurijoNo, fetchedAt };
  } catch (error) {
    const message = error?.name === 'AbortError'
      ? `${timeoutMs / 1000}秒でタイムアウトしました。`
      : `通信エラー: ${error?.message || String(error)}`;
    return { ...emptyResult(message), okurijoNo, fetchedAt };
  } finally {
    clearTimeout(timeout);
  }
}

function formatResult(result) {
  if (!result.ok) return `送り状No.: ${result.okurijoNo ?? '(不正な番号)'}\nエラー: ${result.error}`;
  const lines = [
    `お問い合せ送り状No.: ${result.okurijoNo}`,
    `最新荷物状況: ${result.status ?? '-'}`,
    result.statusDetail,
    `配達予定日: ${result.scheduledDeliveryDate ?? '-'}`,
    `出荷日: ${result.shippedDate ?? '-'}`,
    `集荷に関するお問い合せ: ${result.pickupOffice ?? '-'}`,
    `配達に関するお問い合せ: ${result.deliveryOffice ?? '-'}`,
    `お荷物個数: ${result.packageCount ?? '-'}`,
    '荷物状況の履歴:',
    ...result.history.map(item => `  ${item.status ?? '-'} / ${item.datetime ?? '-'} / ${item.office ?? '-'}`),
  ];
  return lines.filter(line => line != null).join('\n');
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function main({ args = process.argv.slice(2), log = console.log, fetchImpl = fetch } = {}) {
  const json = args.includes('--json');
  const inputs = args.filter(arg => arg !== '--json');
  if (!inputs.length) {
    log('使い方: node tools/sagawa-track.mjs <送り状番号> [<送り状番号> ...] [--json]');
    return 1;
  }

  const results = [];
  for (let index = 0; index < inputs.length; index += 1) {
    const okurijoNo = normalizeOkurijoNo(inputs[index]);
    results.push(okurijoNo
      ? await fetchSagawaTracking(okurijoNo, { fetchImpl })
      : { ...emptyResult(`送り状番号はハイフン・空白を除いて12桁の数字で指定してください: ${inputs[index]}`), okurijoNo: inputs[index], fetchedAt: new Date().toISOString() });
    if (index < inputs.length - 1) await wait(1_000);
  }

  if (json) log(JSON.stringify(results, null, 2));
  else log(results.map(formatResult).join('\n\n---\n\n'));
  return results.every(result => result.ok) ? 0 : 1;
}

if (isEntry(import.meta.url)) process.exitCode = await main();
