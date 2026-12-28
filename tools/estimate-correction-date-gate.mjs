#!/usr/bin/env node
/**
 * estimate-correction-date-gate.mjs — 見積訂正の希望日ゲート
 *
 * 見積の訂正・再送依頼メールから受付表を作るとき、希望日に月の指定がない
 * （例: 「14日までに再送」）にもかかわらず日付欄に値が入っていないかを検証する。
 * 月が特定できない日付は空欄のままにし、原文は原文欄に残すべき。
 *
 * 使い方:
 *   node tools/estimate-correction-date-gate.mjs --original "14日までに再送" --date "2026-12-14"
 *   → exit 2 （月の指定がないのに日付が設定されている）
 *
 *   node tools/estimate-correction-date-gate.mjs --original "12月14日までに再送" --date "2026-12-14"
 *   → exit 0 （月の指定あり）
 *
 *   node tools/estimate-correction-date-gate.mjs --original "14日までに再送" --date ""
 *   → exit 0 （日付欄が空で正しい）
 *
 *   echo '{"originalText":"14日までに再送","parsedDate":"2026-12-14"}' | node tools/estimate-correction-date-gate.mjs --json
 *   → exit 2
 */
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';

export const GATE_CONTRACT = {
  name: 'estimate-correction-date-gate',
  remedies: [
    { kind: 'repo-file', ref: 'portable-knowhow/40_見積訂正の希望日は原文と日付を分ける.md' },
  ],
};

/**
 * 日付のみの参照パターン（月の指定がない日付表現）
 * 「14日」「14日まで」「14日までに再送」など
 * 「12月14日」のような月の指定があるものは除外
 */
const DAY_ONLY_PATTERNS = [
  /(\d{1,2})日(?![年月]|\d)/,        // 「14日」「14日まで」 直後に年月が続かない
  /(\d{1,2})日[まで|以降|以前|後|以内|着|必着|中]/,  // 「14日までに」「14日必着」
  /(\d{1,2})日[には]?$/,              // 文末の「14日」
];

/**
 * 月の指定があるか
 */
function hasMonthSpec(text) {
  return /(\d{1,2})月/.test(text);
}

/**
 * 年も含めた完全な日付指定か
 */
function hasYearSpec(text) {
  return /\d{4}年|\d{2}[/-]\d{1,2}[/-]|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(text);
}

/**
 * 原文から月の指定なしで日だけ言及しているパターンを検出
 * @param {string} originalText - 原文（メール本文など）
 * @returns {{ found: boolean, mentionedDay?: number, match?: string }}
 */
export function detectDayOnlyDate(originalText) {
  const text = String(originalText || '').normalize('NFKC');
  if (!text) return { found: false };

  // 年・月の指定があれば、日だけのパターンには該当しない
  if (hasMonthSpec(text) || hasYearSpec(text)) return { found: false };

  for (const pattern of DAY_ONLY_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      return { found: true, mentionedDay: parseInt(match[1], 10), match: match[0] };
    }
  }
  return { found: false };
}

/**
 * 希望日の検証
 * @param {string} originalText - 原文（メール本文の該当部分）
 * @param {string|null} parsedDate - パースされた日付（YYYY-MM-DD または空文字列）
 * @returns {{ valid: boolean, reason: string, gate: string }}
 */
export function validateEstimateDate(originalText, parsedDate) {
  const dateValue = String(parsedDate || '').trim();

  // 日付が設定されていなければ検証不要
  if (!dateValue) {
    return { valid: true, reason: '', gate: 'estimate-correction-date-gate' };
  }

  // 日付が設定されている場合、原文に月指定がない日だけの言及がないか
  const dayOnly = detectDayOnlyDate(originalText);
  if (dayOnly.found) {
    return {
      valid: false,
      reason: `希望日「${originalText}」に月の指定がありません（${dayOnly.match}）。日付欄は空欄にし、原文は原文欄に残してください。`,
      gate: 'estimate-correction-date-gate',
    };
  }

  return { valid: true, reason: '', gate: 'estimate-correction-date-gate' };
}

/**
 * 受付表の行として検証（高レベルAPI）
 * @param {Array<{originalText: string, dateCell: string}>} rows
 * @returns {Array<{row: number, valid: boolean, reason: string}>}
 */
export function validateTableRows(rows) {
  return (rows || []).map((row, index) => {
    const result = validateEstimateDate(row.originalText, row.dateCell);
    return { row: index + 1, ...result };
  });
}

export function parseArgs(args = process.argv.slice(2)) {
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--original':
        opts.originalText = args[++i];
        break;
      case '--date':
        opts.parsedDate = args[++i];
        break;
      case '--json':
        opts.jsonInput = true;
        break;
      case '--table':
        opts.tableFile = args[++i];
        break;
      default:
        // ignore unknown
    }
  }
  return opts;
}

export async function main({ args = process.argv.slice(2), stdin = process.stdin, log = console.log, exit = process.exit } = {}) {
  const opts = parseArgs(args);

  if (opts.jsonInput) {
    // JSON を標準入力から読み取る
    const chunks = [];
    for await (const chunk of stdin) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (Array.isArray(input)) {
      const results = validateTableRows(input);
      const hasInvalid = results.some(r => !r.valid);
      log(JSON.stringify(results, null, 2));
      exit(hasInvalid ? 2 : 0);
    } else {
      const result = validateEstimateDate(input.originalText || '', input.parsedDate || '');
      log(JSON.stringify(result, null, 2));
      exit(result.valid ? 0 : 2);
    }
  } else if (opts.tableFile) {
    const content = fs.readFileSync(opts.tableFile, 'utf8');
    const rows = JSON.parse(content);
    const results = validateTableRows(rows);
    const hasInvalid = results.some(r => !r.valid);
    log(JSON.stringify(results, null, 2));
    exit(hasInvalid ? 2 : 0);
  } else if (opts.originalText !== undefined) {
    const result = validateEstimateDate(opts.originalText, opts.parsedDate || '');
    log(JSON.stringify(result, null, 2));
    exit(result.valid ? 0 : 2);
  } else {
    log(JSON.stringify({ error: '--original <text> --date <date> または --json で標準入力からJSONを渡してください' }));
    exit(64);
  }
}

if (isEntry(import.meta.url)) await main();