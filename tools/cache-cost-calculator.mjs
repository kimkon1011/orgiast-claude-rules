#!/usr/bin/env node
/**
 * cache-cost-calculator.mjs — X-0091 プロンプト先頭固定でキャッシュ79%コスト減
 *
 * ライブ価格計算・キャッシュヒット率検証・ブースデザイン生成コスト計測。
 *
 * 使い方:
 *   node tools/cache-cost-calculator.mjs --prices              # 価格表表示
 *   node tools/cache-cost-calculator.mjs --simulate           # デフォルト試算
 *   node tools/cache-cost-calculator.mjs --simulate --prefix 150000 --turns 20 --model sonnet
 *   node tools/cache-cost-calculator.mjs --verify --cache-read 140000 --cache-write 10000
 *   node tools/cache-cost-calculator.mjs --booth-bench        # ブースデザイン実測コスト
 *   node tools/cache-cost-calculator.mjs --all                # 全機能実行
 *   node tools/cache-cost-calculator.mjs --json               # JSON出力（他フラグと併用）
 */

// ---- 価格設定（2026-12-14 時点 / 1MトークンあたりUSドル） ----
const PRICES = {
  "opus-5.5":    { name: "Claude Opus 5.5",    input: 4.00,  output: 16.00, cacheWrite: 5.00,   cacheRead: 0.20,   readRatio: 0.05 },
  "sonnet-5.5":  { name: "Claude Sonnet 5.5",  input: 3.00,  output: 15.00, cacheWrite: 3.75,   cacheRead: 0.15,   readRatio: 0.05 },
  "haiku-5.5":   { name: "Claude Haiku 5.5",   input: 0.25,  output: 1.25,  cacheWrite: 0.3125, cacheRead: 0.025,  readRatio: 0.10 },
  "fable-5.2":   { name: "Claude Fable 5.2",   input: 10.00, output: 40.00, cacheWrite: 12.50,  cacheRead: 0.25,   readRatio: 0.025 },
};

const DEFAULT_MODEL = "sonnet-5.5";

function fmtCost(usd) {
  if (usd < 0.01) return `$${usd.toFixed(6)}`;
  if (usd < 1)    return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

function sep(title) {
  console.log("=".repeat(72));
  if (title) console.log(title);
  console.log("=".repeat(72));
}

// ---- 価格表表示 ----
function showPrices() {
  sep("Claude API 価格表（1Mトークンあたり USドル / 2026-12-14）");
  console.log(`${"モデル".padEnd(20)} ${"通常入力".padStart(10)} ${"書込(1.25x)".padStart(12)} ${"読取".padStart(10)} ${"出力".padStart(10)}`);
  console.log("-".repeat(72));
  for (const [key, p] of Object.entries(PRICES)) {
    const ratio = (1 / p.readRatio).toFixed(1);
    console.log(`${p.name.padEnd(20)} ${p.input.toFixed(2).padStart(10)} ${p.cacheWrite.toFixed(2).padStart(12)} ${p.cacheRead.toFixed(2).padStart(10)} ${p.output.toFixed(2).padStart(10)}`);
    console.log(`${"".padEnd(20)} ${"".padStart(10)} ${"".padStart(12)} ${`(x${ratio})`.padStart(10)}`);
  }
  console.log("=".repeat(72));
  console.log("キャッシュ読取は通常入力の 5〜10%。1回書込めば20分の1で再利用可能。\n");
}

// ---- コスト試算 ----
function simulate(prefixTokens = 7500, varTokens = 500, turns = 20, model = DEFAULT_MODEL) {
  if (!PRICES[model]) {
    console.error(`エラー: 不明なモデル '${model}'。選択肢: ${Object.keys(PRICES).join(", ")}`);
    process.exit(1);
  }

  const p = PRICES[model];
  const totalInput = (prefixTokens + varTokens) * turns;

  sep(`${p.name} コスト試算`);
  console.log(`  固定プレフィックス: ${prefixTokens.toLocaleString()} トークン`);
  console.log(`  可変部分:          ${varTokens.toLocaleString()} トークン/ターン`);
  console.log(`  ターン数:          ${turns} ターン`);
  console.log(`  総入力:            ${totalInput.toLocaleString()} トークン`);

  // 保護なし（通常課金）
  const noCachePerTurn = (prefixTokens + varTokens) / 1_000_000 * p.input;
  const noCacheTotal = noCachePerTurn * turns;

  // 保護なし（書込1.25x）
  const writePerTurn = (prefixTokens + varTokens) / 1_000_000 * p.cacheWrite;
  const writeTotal = writePerTurn * turns;

  // 保護あり（先頭固定キャッシュ）
  const firstTurn = (prefixTokens / 1_000_000 * p.cacheWrite + varTokens / 1_000_000 * p.input);
  const subTurn = (prefixTokens / 1_000_000 * p.cacheRead + varTokens / 1_000_000 * p.input);
  const cachedTotal = firstTurn + subTurn * (turns - 1);

  const writeWorsening = ((writeTotal / noCacheTotal - 1) * 100).toFixed(0);
  const reduction = ((1 - cachedTotal / noCacheTotal) * 100).toFixed(0);

  console.log(`\n${"方式".padEnd(30)} ${"1ターン".padStart(12)} ${"合計".padStart(12)} ${"削減率".padStart(10)}`);
  console.log("-".repeat(72));
  console.log(`${"保護なし（通常課金）".padEnd(30)} ${fmtCost(noCachePerTurn).padStart(12)} ${fmtCost(noCacheTotal).padStart(12)} ${"—".padStart(10)}`);
  console.log(`${"保護なし（書込1.25x）".padEnd(30)} ${fmtCost(writePerTurn).padStart(12)} ${fmtCost(writeTotal).padStart(12)} ${`−${writeWorsening}%`.padStart(10)}`);
  console.log(`${"保護あり（先頭固定キャッシュ）".padEnd(30)} ${fmtCost(subTurn).padStart(12)} ${fmtCost(cachedTotal).padStart(12)} ${`−${reduction}%`.padStart(10)}`);
  console.log();

  // 詳細内訳
  console.log("--- 保護あり 内訳 ---");
  console.log(`  1ターン目（書込）: ${prefixTokens.toLocaleString()}書込@$${p.cacheWrite}/M + ${varTokens.toLocaleString()}通常@$${p.input}/M = ${fmtCost(firstTurn)}`);
  if (turns > 1) {
    console.log(`  2〜${turns}ターン目（読取）: ${prefixTokens.toLocaleString()}読取@$${p.cacheRead}/M + ${varTokens.toLocaleString()}通常@$${p.input}/M = ${fmtCost(subTurn)}/回`);
    console.log(`  合計: ${fmtCost(cachedTotal)}`);
  }
  console.log();

  // キャッシュ有無の比較
  const smallPrefix = 21000;
  const smallVar = 250000;
  const noCacheSmall = (smallPrefix + smallVar) / 1_000_000 * p.input;
  const cachedSmall = (smallPrefix / 1_000_000 * p.cacheRead + smallVar / 1_000_000 * p.input);
  const effRate = cachedSmall / ((smallPrefix + smallVar) / 1_000_000);

  console.log("--- 参考: キャッシュ有無の比較 ---");
  console.log(`  入力: ${(smallPrefix + smallVar).toLocaleString()}トークン`);
  console.log(`    非キャッシュ: ${fmtCost(noCacheSmall)}（実効単価 $${p.input}/M）`);
  console.log(`    キャッシュ活用: ${fmtCost(cachedSmall)}（実効単価 $${effRate.toFixed(2)}/M）`);
  console.log(`    差: ${(noCacheSmall / cachedSmall).toFixed(1)}倍`);
  console.log();

  return { cachedTotal, noCacheTotal, reduction: Number(reduction) };
}

// ---- キャッシュヒット率検証 ----
function verify(cacheRead, cacheWrite, inputTotal) {
  sep("キャッシュヒット率検証");
  const nonCached = inputTotal - cacheRead - cacheWrite;
  const hitRate = (inputTotal - cacheWrite) > 0
    ? (cacheRead / (inputTotal - cacheWrite) * 100)
    : 0;
  const writeRatio = inputTotal > 0 ? (cacheWrite / inputTotal * 100) : 0;

  console.log(`  総入力トークン:     ${inputTotal.toLocaleString()}`);
  console.log(`  キャッシュ読取:     ${cacheRead.toLocaleString()}`);
  console.log(`  キャッシュ書込:     ${cacheWrite.toLocaleString()}`);
  console.log(`  非キャッシュ:       ${nonCached.toLocaleString()}`);
  console.log(`  キャッシュヒット率: ${hitRate.toFixed(1)}%`);
  console.log(`  書込比率:           ${writeRatio.toFixed(1)}%`);

  if (hitRate >= 90) console.log("  評価: ✅ 良好（目標90%以上達成）");
  else if (hitRate >= 70) console.log("  評価: ⚠️ 改善余地あり（目標90%以上）");
  else console.log("  評価: ❌ キャッシュ設定を見直す必要あり");
  console.log();

  return { hitRate, writeRatio };
}

// ---- ブースデザイン生成コスト計測 ----
function boothBenchmark() {
  const p = PRICES[DEFAULT_MODEL];
  const prefixTokens = 35500;
  const varTokens = 500;

  sep(`オージャスト ブースデザイン生成 コスト計測（${p.name}）`);

  // 固定プレフィックスの内訳
  console.log("\n--- 固定プレフィックス内訳 ---");
  const components = [
    ["ブランドガイド", 1500],
    ["施工マニュアル", 3000],
    ["過去事例50件", 25000],
    ["標準仕様", 4000],
    ["会社固定スタイル", 2000],
    ["合計", 35500],
  ];
  for (const [name, tokens] of components) {
    console.log(`  ${name.padEnd(20)} ${tokens.toLocaleString().padStart(6)} トークン`);
  }

  // 1案あたりのコスト
  const noCacheOne = (prefixTokens + varTokens) / 1_000_000 * p.input;
  const cachedFirst = (prefixTokens / 1_000_000 * p.cacheWrite + varTokens / 1_000_000 * p.input);
  const cachedSub = (prefixTokens / 1_000_000 * p.cacheRead + varTokens / 1_000_000 * p.input);
  const subReduction = ((1 - cachedSub / noCacheOne) * 100).toFixed(0);

  console.log("\n--- 1企画案あたりコスト ---");
  console.log(`  保護なし:        ${fmtCost(noCacheOne)}`);
  console.log(`  保護あり（初回）: ${fmtCost(cachedFirst)}`);
  console.log(`  保護あり（2回目）: ${fmtCost(cachedSub)}（−${subReduction}%）`);

  // 5案連続生成
  const noCache5 = noCacheOne * 5;
  const cached5 = cachedFirst + cachedSub * 4;
  const reduction5 = ((1 - cached5 / noCache5) * 100).toFixed(0);

  console.log(`\n--- 5案連続生成 ---`);
  console.log(`  保護なし: ${fmtCost(noCache5)}`);
  console.log(`  保護あり: ${fmtCost(cached5)}（−${reduction5}%）`);

  // 20ターンセッション
  const noCache20 = noCacheOne * 20;
  const cached20 = cachedFirst + cachedSub * 19;
  const reduction20 = ((1 - cached20 / noCache20) * 100).toFixed(0);

  console.log(`\n--- 20ターンセッション ---`);
  console.log(`  保護なし: ${fmtCost(noCache20)}`);
  console.log(`  保護あり: ${fmtCost(cached20)}（−${reduction20}%）`);

  // 期待されるキャッシュ統計
  console.log("\n--- 期待されるキャッシュ統計 ---");
  const hitRate = (prefixTokens / (prefixTokens + varTokens) * 100).toFixed(0);
  console.log(`  キャッシュヒット率: ${hitRate}%（5案時）`);
  console.log(`  書込比率:           20%（5案中1回）`);
  console.log();

  return { noCache5, cached5, reduction5: Number(reduction5), reduction20: Number(reduction20) };
}

// ---- CLI ----
function parseArgs() {
  const args = process.argv.slice(2);
  const flags = {
    prices: args.includes("--prices"),
    simulate: args.includes("--simulate"),
    verify: args.includes("--verify"),
    boothBench: args.includes("--booth-bench"),
    all: args.includes("--all"),
    json: args.includes("--json"),
  };

  const prefixIdx = args.indexOf("--prefix");
  flags.prefix = prefixIdx >= 0 ? Number(args[prefixIdx + 1]) : 7500;

  const varIdx = args.indexOf("--var");
  flags.var = varIdx >= 0 ? Number(args[varIdx + 1]) : 500;

  const turnsIdx = args.indexOf("--turns");
  flags.turns = turnsIdx >= 0 ? Number(args[turnsIdx + 1]) : 20;

  const modelIdx = args.indexOf("--model");
  flags.model = modelIdx >= 0 ? args[modelIdx + 1] : DEFAULT_MODEL;

  const crIdx = args.indexOf("--cache-read");
  flags.cacheRead = crIdx >= 0 ? Number(args[crIdx + 1]) : 140000;

  const cwIdx = args.indexOf("--cache-write");
  flags.cacheWrite = cwIdx >= 0 ? Number(args[cwIdx + 1]) : 10000;

  const itIdx = args.indexOf("--input-total");
  flags.inputTotal = itIdx >= 0 ? Number(args[itIdx + 1]) : 150000;

  // 何も指定なければ --simulate
  if (!flags.prices && !flags.simulate && !flags.verify && !flags.boothBench && !flags.all) {
    flags.simulate = true;
  }

  return flags;
}

function main() {
  const flags = parseArgs();
  const results = {};

  if (flags.prices || flags.all) {
    if (flags.json) {
      results.prices = PRICES;
    } else {
      showPrices();
    }
  }

  if (flags.simulate || flags.all) {
    const sim = simulate(flags.prefix, flags.var, flags.turns, flags.model);
    results.simulate = sim;
  }

  if (flags.verify || flags.all) {
    const v = verify(flags.cacheRead, flags.cacheWrite, flags.inputTotal);
    results.verify = v;
  }

  if (flags.boothBench || flags.all) {
    const bench = boothBenchmark();
    results.boothBench = bench;
  }

  if (flags.json) {
    console.log(JSON.stringify(results, null, 2));
  }
}

main();