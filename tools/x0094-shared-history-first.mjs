#!/usr/bin/env node
// tools/x0094-shared-history-first.mjs — X-0094: 共有履歴を先頭固定し、連続セッション化した場合の純粋なトークン会計。
// 使い方: node tools/x0094-shared-history-first.mjs [--calls N] [--json]
// 正本: PROMPT-x0094-shared-history-first.md。定数だけで計算し、外部APIは呼ばない。
// 会計前提: 末尾配置は質問で接頭辞が分岐するため、warm/coldとも読取・書込なし。
// 先頭配置のcoldは毎回全入力を書込、warmは初回全入力を書込、以降は状態読取＋追記。

import { isEntry } from './is-entry.mjs';

export const CONSTANTS = Object.freeze({
  tokens: Object.freeze({ SYSTEM: 2_000, SHARED_DOCS: 49_000, QUESTION: 800, ANSWER: 6_000 }),
  rates: Object.freeze({ INPUT: 3.00, CACHE_WRITE: 3.75, CACHE_READ: 0.30, OUTPUT: 15.00 }),
  CALL_PLAN: Object.freeze([
    '図面Q1', '図面Q2', '図面Q3', '図面Q4', '仕様確認1', '仕様確認2',
    '部材選定1', '部材選定2', '見積文言', '当日差替',
  ]),
});

const MILLION = 1_000_000;
const CLAIMED = Object.freeze({ beforeCost: 121.60, afterCost: 66.26 });

function normalizeCalls(calls) {
  const value = calls ?? CONSTANTS.CALL_PLAN.length;
  if (!Number.isInteger(value) || value < 1 || value > CONSTANTS.CALL_PLAN.length) {
    throw new RangeError(`calls は1〜${CONSTANTS.CALL_PLAN.length}の整数で指定してください。`);
  }
  return value;
}

/** 1-baseのコール番号に対する入力ストリームを構築する。 */
export function buildRequestStream(callIndex, ordering) {
  if (!Number.isInteger(callIndex) || callIndex < 1) {
    throw new RangeError('callIndex は1以上の整数で指定してください。');
  }
  if (!['ordered', 'misordered'].includes(ordering)) {
    throw new RangeError('ordering は ordered または misordered で指定してください。');
  }

  const { SYSTEM, SHARED_DOCS, QUESTION, ANSWER } = CONSTANTS.tokens;
  const history = (callIndex - 1) * (QUESTION + ANSWER);
  const historyBlock = history > 0 ? [{ label: 'history', tokens: history }] : [];
  if (ordering === 'ordered') {
    return [
      { label: 'system', tokens: SYSTEM },
      { label: 'shared_docs', tokens: SHARED_DOCS },
      ...historyBlock,
      { label: 'question', tokens: QUESTION },
    ];
  }
  return [
    { label: 'system', tokens: SYSTEM },
    { label: 'question', tokens: QUESTION },
    ...historyBlock,
    { label: 'shared_docs', tokens: SHARED_DOCS },
  ];
}

const tokenCost = (tokens, rate) => tokens * rate / MILLION;

/** 指定モードで1ジョブをシミュレートし、コール別・合計の内訳を返す。 */
export function simulateJob({ ordering, warmth, calls } = {}) {
  if (!['ordered', 'misordered'].includes(ordering)) {
    throw new RangeError('ordering は ordered または misordered で指定してください。');
  }
  if (!['warm', 'cold'].includes(warmth)) {
    throw new RangeError('warmth は warm または cold で指定してください。');
  }
  const callCount = normalizeCalls(calls);
  const { SYSTEM, SHARED_DOCS, QUESTION, ANSWER } = CONSTANTS.tokens;
  const turnTokens = QUESTION + ANSWER;
  const details = [];

  for (let callIndex = 1; callIndex <= callCount; callIndex += 1) {
    const stream = buildRequestStream(callIndex, ordering);
    const streamTokens = stream.reduce((sum, block) => sum + block.tokens, 0);
    let inputTokens = 0;
    let cacheWriteTokens = 0;
    let cacheReadTokens = 0;

    if (ordering === 'misordered') inputTokens = streamTokens;
    else if (warmth === 'cold' || callIndex === 1) cacheWriteTokens = streamTokens;
    else {
      // 正本指定の会計式を維持する。状態読取には直前の回答が含まれるが、
      // 追記でも同じ回答を計上するため、読取＋書込は入力よりANSWER分多い。
      // 実APIの課金トークンの分割ではなく、この比較モデル固有の前提。
      cacheReadTokens = SYSTEM + SHARED_DOCS + (callIndex - 1) * turnTokens;
      cacheWriteTokens = turnTokens;
    }

    details.push({
      callIndex,
      name: CONSTANTS.CALL_PLAN[callIndex - 1],
      stream,
      inputTokens,
      cacheWriteTokens,
      cacheReadTokens,
      outputTokens: ANSWER,
    });
  }

  const sum = (key) => details.reduce((total, call) => total + call[key], 0);
  const inputTokens = sum('inputTokens');
  const cacheWriteTokens = sum('cacheWriteTokens');
  const cacheReadTokens = sum('cacheReadTokens');
  const outputTokens = sum('outputTokens');
  const { INPUT, CACHE_WRITE, CACHE_READ, OUTPUT } = CONSTANTS.rates;
  const rawTotalCost = tokenCost(inputTokens, INPUT)
    + tokenCost(cacheWriteTokens, CACHE_WRITE)
    + tokenCost(cacheReadTokens, CACHE_READ)
    + tokenCost(outputTokens, OUTPUT);
  const totalCost = Math.round(rawTotalCost * 100_000_000) / 100_000_000;

  return { calls: details, inputTokens, cacheWriteTokens, cacheReadTokens, outputTokens, totalCost };
}

/** before/orderOnly/warmOnly/afterの4モードを同じトークン・同じモデル料金で比較する。 */
export function runAllModes({ calls } = {}) {
  const callCount = normalizeCalls(calls);
  const before = simulateJob({ ordering: 'misordered', warmth: 'cold', calls: callCount });
  const orderOnly = simulateJob({ ordering: 'ordered', warmth: 'cold', calls: callCount });
  const warmOnly = simulateJob({ ordering: 'misordered', warmth: 'warm', calls: callCount });
  const after = simulateJob({ ordering: 'ordered', warmth: 'warm', calls: callCount });
  const reductionPct = (1 - after.totalCost / before.totalCost) * 100;
  const claimed = {
    ...CLAIMED,
    reductionPct: (1 - CLAIMED.afterCost / CLAIMED.beforeCost) * 100,
  };
  return {
    before,
    orderOnly,
    warmOnly,
    after,
    reductionPct,
    claimed,
    verdict: reductionPct >= claimed.reductionPct
      ? '投稿と同等以上の差（投稿 −45.5%）'
      : '差は出たが投稿より小さい',
  };
}

function printTable(result) {
  const modes = [
    ['before（末尾・cold）', result.before],
    ['orderOnly（先頭・cold）', result.orderOnly],
    ['warmOnly（末尾・warm）', result.warmOnly],
    ['after（先頭・warm）', result.after],
  ];
  console.log('X-0094 共有履歴先頭化＋連続セッション 再計測');
  console.log('前提: 正本指定のトークン会計による試算（外部APIの実測ではありません）。');
  console.table(modes.map(([mode, data]) => ({
    モード: mode,
    コスト: `$${data.totalCost.toFixed(6)}`,
    'before比削減率': `${((1 - data.totalCost / result.before.totalCost) * 100).toFixed(2)}%`,
  })));
  console.log(`投稿主張: $${result.claimed.beforeCost.toFixed(2)} → $${result.claimed.afterCost.toFixed(2)}（−45.5%）`);
  console.log(`再計測: $${result.before.totalCost.toFixed(6)} → $${result.after.totalCost.toFixed(6)}（削減率: ${result.reductionPct.toFixed(2)}%）`);
  console.log(`判定: ${result.verdict}`);
}

function main() {
  const args = process.argv.slice(2);
  const callsIndex = args.indexOf('--calls');
  if (callsIndex >= 0 && callsIndex + 1 >= args.length) throw new Error('--calls の後に整数が必要です。');
  const calls = normalizeCalls(callsIndex >= 0 ? Number(args[callsIndex + 1]) : undefined);
  const result = runAllModes({ calls });
  if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else printTable(result);
}

if (isEntry(import.meta.url)) {
  try { main(); }
  catch (error) {
    console.error(`エラー: ${error.message}`);
    process.exitCode = 1;
  }
}
