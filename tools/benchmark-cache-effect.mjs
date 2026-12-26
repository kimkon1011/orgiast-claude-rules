#!/usr/bin/env node
/**
 * benchmark-cache-effect.mjs — X-0160 キャッシュ有無ベンチマークで最安トークン特定
 *
 * 共有プロンプトのトラフィックをキャッシュあり/なしで比較し、
 * 最安トークンコストをプロバイダ横断で特定する。
 *
 * オージャストでは同一ブースデザイン生成プロンプトを複数回実行し、
 * キャッシュ有無のトークンコストと時間差を測定する。
 *
 * 使い方:
 *   node tools/benchmark-cache-effect.mjs                      # 標準出力（Markdown表）
 *   node tools/benchmark-cache-effect.mjs --json               # JSON出力
 *   node tools/benchmark-cache-effect.mjs --prefix 50000 --turns 10  # カスタム
 *   node tools/benchmark-cache-effect.mjs --provider all       # 全プロバイダ
 *   node tools/benchmark-cache-effect.mjs --provider anthropic # 特定プロバイダ
 */

import { isEntry } from './is-entry.mjs';
import fs from 'node:fs';

// ============================================================
// プロバイダ別価格定義（2026-12-16 時点 / 1Mトークンあたり USドル）
// ============================================================
// cacheWrite: 初回キャッシュ書込時の単価（通常入力の1.25倍）
// cacheRead:  キャッシュ読取時の単価（通常入力の5〜10%）
// ttftCache:  キャッシュヒット時の推定TTFT（ミリ秒）
// ttftCold:   非キャッシュ時の推定TTFT（ミリ秒）
// ============================================================

const PROVIDERS = {
  "anthropic-sonnet-5.5": {
    name: "Claude Sonnet 5.5",
    provider: "Anthropic",
    input: 3.00, output: 15.00,
    cacheWrite: 3.75, cacheRead: 0.15,
    cacheReadRatio: 0.05, // inputの5%
    ttftCacheMs: 400, ttftColdMs: 2000,
    note: "明示的cache_control必須"
  },
  "anthropic-opus-5.5": {
    name: "Claude Opus 5.5",
    provider: "Anthropic",
    input: 4.00, output: 16.00,
    cacheWrite: 5.00, cacheRead: 0.20,
    cacheReadRatio: 0.05,
    ttftCacheMs: 600, ttftColdMs: 3000,
    note: "明示的cache_control必須"
  },
  "anthropic-haiku-5.5": {
    name: "Claude Haiku 5.5",
    provider: "Anthropic",
    input: 0.25, output: 1.25,
    cacheWrite: 0.3125, cacheRead: 0.025,
    cacheReadRatio: 0.10,
    ttftCacheMs: 200, ttftColdMs: 800,
    note: "軽量・高速"
  },
  "anthropic-fable-5.2": {
    name: "Claude Fable 5.2",
    provider: "Anthropic",
    input: 10.00, output: 40.00,
    cacheWrite: 12.50, cacheRead: 0.25,
    cacheReadRatio: 0.025,
    ttftCacheMs: 500, ttftColdMs: 2500,
    note: "高品質・高コスト"
  },
  "openai-gpt-4o": {
    name: "GPT-4o",
    provider: "OpenAI",
    input: 2.50, output: 10.00,
    cacheWrite: 3.125, cacheRead: 0.625,
    cacheReadRatio: 0.25, // 自動キャッシュ、割引率は50%
    ttftCacheMs: 300, ttftColdMs: 1500,
    note: "自動キャッシュ（50%割引）"
  },
  "openai-gpt-4.1": {
    name: "GPT-4.1",
    provider: "OpenAI",
    input: 2.00, output: 8.00,
    cacheWrite: 2.50, cacheRead: 0.50,
    cacheReadRatio: 0.25,
    ttftCacheMs: 350, ttftColdMs: 1800,
    note: "自動キャッシュ（50%割引）、コード特化"
  },
  "openai-o3-mini": {
    name: "o3-mini",
    provider: "OpenAI",
    input: 1.10, output: 4.40,
    cacheWrite: 1.375, cacheRead: 0.275,
    cacheReadRatio: 0.25,
    ttftCacheMs: 400, ttftColdMs: 2000,
    note: "自動キャッシュ、推論特化"
  },
  "google-gemini-2.0-flash": {
    name: "Gemini 2.0 Flash",
    provider: "Google",
    input: 0.10, output: 0.40,
    cacheWrite: 0.125, cacheRead: 0.025,
    cacheReadRatio: 0.25,
    ttftCacheMs: 200, ttftColdMs: 600,
    note: "最安・Context Caching API明示"
  },
  "google-gemini-2.5-pro": {
    name: "Gemini 2.5 Pro",
    provider: "Google",
    input: 1.25, output: 5.00,
    cacheWrite: 1.5625, cacheRead: 0.3125,
    cacheReadRatio: 0.25,
    ttftCacheMs: 400, ttftColdMs: 1500,
    note: "Context Caching API明示"
  },
};

const DEFAULT_PROVIDER = "anthropic-sonnet-5.5";

// ============================================================
// ユーティリティ
// ============================================================

function fmtUsd(usd) {
  if (usd < 0.00001) return `$${usd.toFixed(8)}`;
  if (usd < 0.001) return `$${usd.toFixed(6)}`;
  if (usd < 0.01) return `$${usd.toFixed(5)}`;
  if (usd < 1) return `$${usd.toFixed(4)}`;
  if (usd < 100) return `$${usd.toFixed(2)}`;
  return `$${usd.toFixed(0)}`;
}

function pct(ratio) {
  if (ratio >= 0.995) return "99%+";
  if (ratio >= 0.99) return "99%";
  return `${(ratio * 100).toFixed(0)}%`;
}

function pct1(ratio) {
  return `${(ratio * 100).toFixed(1)}%`;
}

// ============================================================
// コア計算
// ============================================================

/**
 * 指定プロバイダ・モデルでキャッシュ有無のコストを計算
 * @param {string} modelKey - PROVIDERSのキー
 * @param {number} prefixTokens - 固定プレフィックストークン数
 * @param {number} varTokens - 可変部分トークン数/ターン
 * @param {number} turns - 生成回数
 * @returns {object} 計算結果
 */
function calcModel(modelKey, prefixTokens, varTokens, turns) {
  const p = PROVIDERS[modelKey];
  if (!p) throw new Error(`Unknown model: ${modelKey}`);

  const totalInputPerTurn = prefixTokens + varTokens;

  // --- 非キャッシュ ---
  const noCachePerTurn = totalInputPerTurn / 1_000_000 * p.input;
  const noCacheTotal = noCachePerTurn * turns;

  // --- キャッシュあり ---
  // 初回: prefixはcacheWrite、varは通常課金
  const firstTurnCost = (prefixTokens / 1_000_000 * p.cacheWrite) + (varTokens / 1_000_000 * p.input);
  // 2回目以降: prefixはcacheRead、varは通常課金
  const subTurnCost = (prefixTokens / 1_000_000 * p.cacheRead) + (varTokens / 1_000_000 * p.input);
  // キャッシュ合計（入力のみ、出力は非キャッシュと共通）
  const cacheTotal = firstTurnCost + subTurnCost * (turns - 1);

  // 削減率
  const reductionPct = ((1 - cacheTotal / noCacheTotal) * 100).toFixed(0);
  const perTurnSaving = noCachePerTurn - subTurnCost;

  // 時間
  const coldTotalTimeMs = (p.ttftColdMs) * turns; // 簡略化
  const warmTotalTimeMs = p.ttftColdMs + (p.ttftCacheMs) * (turns - 1); // 初回cold、以降warm

  return {
    modelKey,
    name: p.name,
    provider: p.provider,
    noCachePerTurn: Number(noCachePerTurn.toFixed(6)),
    cacheFirstTurn: Number(firstTurnCost.toFixed(6)),
    cacheSubTurn: Number(subTurnCost.toFixed(6)),
    noCacheTurns: Number(noCacheTotal.toFixed(6)),
    cacheTurns: Number(cacheTotal.toFixed(6)),
    perTurnSaving: Number(perTurnSaving.toFixed(6)),
    reductionPct: Number(reductionPct),
    cacheHitRatio: (turns - 1) / turns, // 初回のみ書込、以降読取
    coldTotalTimeMs,
    warmTotalTimeMs,
    timeSaveMs: coldTotalTimeMs - warmTotalTimeMs,
    maxOutputTokens: p.output,
    note: p.note,
  };
}

// ============================================================
// レンダリング
// ============================================================

function renderMarkdownTable(results, prefixTokens, varTokens, turns) {
  let md = `# キャッシュ有無ベンチマーク結果\n\n`;
  md += `**条件**: 固定プレフィックス ${prefixTokens.toLocaleString()} + 可変 ${varTokens.toLocaleString()} トークン、${turns}回生成\n\n`;

  md += `| プロバイダ | モデル | 非キャッシュ | キャッシュ活用 | 削減率 | 1回目(書込) | 2回目以降(読取) | 備考 |\n`;
  md += `|---|---:|---:|---:|---:|:---:|:---:|---|\n`;

  // コスト降順（高い順）
  const sorted = [...results].sort((a, b) => b.noCacheTurns - a.noCacheTurns);

  for (const r of sorted) {
    md += `| ${r.provider} | ${r.name} `;
    md += `| ${fmtUsd(r.noCacheTurns)} `;
    md += `| ${fmtUsd(r.cacheTurns)} `;
    md += `| ${r.reductionPct}% `;
    md += `| ${fmtUsd(r.cacheFirstTurn)} | ${fmtUsd(r.cacheSubTurn)} `;
    md += `| ${r.note} |\n`;
  }

  md += `\n### キャッシュ有無の差（Sonnet 5.5 例）\n\n`;
  const sonnet = results.find(r => r.modelKey === "anthropic-sonnet-5.5");
  if (sonnet) {
    md += `- **非キャッシュ**: ${fmtUsd(sonnet.noCachePerTurn)}/回 → ${turns}回で ${fmtUsd(sonnet.noCacheTurns)}\n`;
    md += `- **キャッシュ初回**: ${fmtUsd(sonnet.cacheFirstTurn)}（書込課金）\n`;
    md += `- **キャッシュ2回目以降**: ${fmtUsd(sonnet.cacheSubTurn)}/回（読取課金、−${((1 - sonnet.cacheSubTurn / sonnet.noCachePerTurn) * 100).toFixed(0)}%）\n`;
    md += `- **${turns}回合計**: ${fmtUsd(sonnet.cacheTurns)}（−${sonnet.reductionPct}%）\n`;
    md += `- **時間**: 非キャッシュ ${(sonnet.coldTotalTimeMs / 1000).toFixed(1)}秒 → キャッシュ ${(sonnet.warmTotalTimeMs / 1000).toFixed(1)}秒（−${((1 - sonnet.warmTotalTimeMs / sonnet.coldTotalTimeMs) * 100).toFixed(0)}%）\n`;
  }

  md += `\n### ターン数別コスト比較（Sonnet 5.5）\n\n`;
  md += `| ターン数 | 非キャッシュ | キャッシュ活用 | 削減率 |\n`;
  md += `|---|---:|---:|---|\n`;
  for (const t of [1, 2, 3, 5, 10, 20, 50]) {
    const r = calcModel("anthropic-sonnet-5.5", prefixTokens, varTokens, t);
    md += `| ${t}回 | ${fmtUsd(r.noCacheTurns)} | ${fmtUsd(r.cacheTurns)} | ${r.reductionPct}% |\n`;
  }

  return md;
}

function renderJson(results, prefixTokens, varTokens, turns) {
  return JSON.stringify({
    benchmark: "cache-effect",
    xNumber: "X-0160",
    date: new Date().toISOString().slice(0, 10),
    condition: { prefixTokens, varTokens, turns },
    results: results.map(r => ({
      model: r.name,
      provider: r.provider,
      noCachePerTurn: r.noCachePerTurn,
      cacheFirstTurn: r.cacheFirstTurn,
      cacheSubTurn: r.cacheSubTurn,
      noCacheTotal: r.noCacheTurns,
      cacheTotal: r.cacheTurns,
      reductionPct: r.reductionPct,
      coldTimeSec: r.coldTotalTimeMs / 1000,
      warmTimeSec: r.warmTotalTimeMs / 1000,
      timeSavingSec: r.timeSaveMs / 1000,
    })),
  }, null, 2);
}

// ============================================================
// CLI
// ============================================================

function parseArgs(args = process.argv.slice(2)) {
  const opts = { provider: "all", json: false, prefix: 35500, var: 500, turns: 5, out: null };
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--json": opts.json = true; break;
      case "--provider":
        opts.provider = args[++i] || "all";
        break;
      case "--prefix":
        opts.prefix = parseInt(args[++i], 10) || 35500;
        break;
      case "--var":
        opts.var = parseInt(args[++i], 10) || 500;
        break;
      case "--turns":
        opts.turns = parseInt(args[++i], 10) || 5;
        break;
      case "--out":
        opts.out = args[++i];
        break;
      case "--help": case "-h":
        console.log(`使い方: node tools/benchmark-cache-effect.mjs [options]

オプション:
  --json               JSON形式で出力
  --provider <key>     プロバイダ絞り込み（all, anthropic, openai, google, またはモデルキー）
  --prefix <n>         固定プレフィックストークン数（デフォルト: 35500）
  --var <n>            可変部分トークン数（デフォルト: 500）
  --turns <n>          生成回数（デフォルト: 5）
  --out <file>         出力ファイル
  --help, -h           このヘルプを表示
`);
        process.exit(0);
    }
  }
  return opts;
}

function main(args = process.argv.slice(2)) {
  const opts = parseArgs(args);
  const prefixTokens = opts.prefix;
  const varTokens = opts.var;
  const turns = opts.turns;

  // プロバイダフィルタ
  const filter = opts.provider;
  let keys = Object.keys(PROVIDERS);
  if (filter === "anthropic") {
    keys = keys.filter(k => k.startsWith("anthropic-"));
  } else if (filter === "openai") {
    keys = keys.filter(k => k.startsWith("openai-"));
  } else if (filter === "google") {
    keys = keys.filter(k => k.startsWith("google-"));
  } else if (filter !== "all" && PROVIDERS[filter]) {
    keys = [filter];
  } else if (filter !== "all") {
    console.error(`Unknown provider filter: '${filter}'. Use: all, anthropic, openai, google, or a model key.`);
    process.exit(1);
  }

  const results = keys.map(k => calcModel(k, prefixTokens, varTokens, turns));
  results.sort((a, b) => a.cacheTurns - b.cacheTurns); // キャッシュ時コスト順

  if (opts.json) {
    const output = renderJson(results, prefixTokens, varTokens, turns);
    if (opts.out) {
      fs.writeFileSync(opts.out, output);
      console.log(`Wrote to ${opts.out}`);
    } else {
      console.log(output);
    }
  } else {
    console.log(renderMarkdownTable(results, prefixTokens, varTokens, turns));
    // 最大削減率のモデルを表示
    const best = results.reduce((a, b) => a.cacheTurns < b.cacheTurns ? a : b);
    const worst = results.reduce((a, b) => a.noCachePerTurn > b.noCachePerTurn ? a : b);
    console.log(`\n--- サマリ ---`);
    console.log(`最安キャッシュ: ${best.name} = ${fmtUsd(best.cacheTurns)} (${turns}回)`);
    console.log(`最大削減額: ${worst.name} = ${fmtUsd(worst.noCacheTurns)} → ${fmtUsd(worst.cacheTurns)} (−${worst.reductionPct}%)`);
    console.log(`時間短縮: ${(results[0].timeSaveMs / 1000).toFixed(1)}〜${(results[results.length - 1].timeSaveMs / 1000).toFixed(1)}秒/turn`);
  }
}

if (isEntry(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}