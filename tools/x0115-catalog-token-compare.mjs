#!/usr/bin/env node
/**
 * x0115-catalog-token-compare.mjs — X-0115 ツール定義を毎回載せず150K→2K
 *
 * 投稿数値: 150K→2K（98.7%）。巨大カタログを毎回プロンプトに貼らない。
 *
 * オージャストでは全部材・価格表を全文投入せず、必要な品目だけ参照する案と
 * 全文貼り付け案で同一提案のトークン数を比較する。
 *
 * 使い方:
 *   node tools/x0115-catalog-token-compare.mjs --help
 *   node tools/x0115-catalog-token-compare.mjs --demo          # デフォルト案件で比較
 *   node tools/x0115-catalog-token-compare.mjs --cases cases.json  # 複数案件で一括比較
 *   node tools/x0115-catalog-token-compare.mjs --tokenize <text>   # テキストのトークン推定
 *
 * 比較方式:
 *   A) 全文貼り付け: カタログJSON全体 + 案件指示 → トークン数
 *   B) 必要品目だけ: 案件からキーワード抽出 → 該当カテゴリのみ抽出 + 案件指示 → トークン数
 *
 * 新規 Claude API は使わない。トークン推定は文字ベース概算（混在テキスト）。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ───────────────────────────────────────────────────────────────
// 1. カタログの読み込み
// ───────────────────────────────────────────────────────────────

const CATALOG_PATH = path.join(__dirname, 'x0115-catalog-data.json');

export function loadCatalog() {
  return JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
}

// ───────────────────────────────────────────────────────────────
// 2. トークン推定
//    日本語混在テキストの近似値: 1トークン ≒ 2.5文字（実測ベース）。
//    純粋な英数字JSONは 1トークン ≒ 4文字程度だが、カタログは日本語
//    商品名・単位を含むので 2.5 文字/トークン で近似する。
// ───────────────────────────────────────────────────────────────

export function estimateTokens(text, charsPerToken = 2.5) {
  const len = typeof text === 'string' ? text.length : String(text).length;
  return Math.ceil(len / charsPerToken);
}

// ───────────────────────────────────────────────────────────────
// 3. カタログの直列化
// ───────────────────────────────────────────────────────────────

/** カタログ全体を1つのテキストにする（全文貼り付け案） */
export function serializeFullCatalog(catalog) {
  const parts = [];
  parts.push(`# 展示会ブース部材カタログ v${catalog.meta.version}`);
  parts.push(catalog.meta.description);
  parts.push('');

  for (const cat of catalog.categories) {
    parts.push(`## ${cat.name}（${cat.id}）`);
    for (const item of cat.items) {
      parts.push(
        `- ${item.code} ${item.name} @${item.price}円/${item.unit} ${item.weight_kg}kg` +
          (item.fire_rated ? ' 防炎' : '')
      );
    }
    parts.push('');
  }

  // 消防情報
  parts.push('## 消防・安全情報');
  parts.push(`必要書類: ${catalog.fireSafety.requiredItems.join('、')}`);
  parts.push(
    `高さ制限: 標準 ${catalog.fireSafety.maxBoothHeight.default}mm / ` +
      `アイランド ${catalog.fireSafety.maxBoothHeight.island}mm / ` +
      `2階建 ${catalog.fireSafety.maxBoothHeight.twoStory}mm`
  );
  if (catalog.fireSafety.notes) parts.push(`備考: ${catalog.fireSafety.notes}`);

  return parts.join('\n');
}

/** 案件に必要な品目だけ抽出する（必要品目だけ参照案） */
export function selectRelevantItems(catalog, request) {
  const keywords = extractKeywords(request);
  const matched = { meta: catalog.meta, categories: [], fireSafety: catalog.fireSafety };

  for (const cat of catalog.categories) {
    // カテゴリ名またはIDがキーワードにマッチすれば、そのカテゴリを含める
    const catText = (cat.name + ' ' + cat.id).toLowerCase();
    const catMatches = matchesAny(catText, keywords);

    const matchedItems = catMatches
      ? cat.items // カテゴリが合えば全品目を含める（投稿のユースケースを再現）
      : cat.items.filter((item) => {
          const itemText = [item.code, item.name, item.unit].join(' ').toLowerCase();
          return matchesAny(itemText, keywords);
        });

    if (matchedItems.length > 0) {
      matched.categories.push({ ...cat, items: matchedItems });
    }
  }

  return matched;
}

/** テキストとキーワードのマッチスコア（0〜1） */
export function matchScore(text, keywords) {
  const lower = text.toLowerCase();
  let hits = 0;
  for (const kw of keywords) {
    if (lower.includes(kw.toLowerCase())) hits++;
  }
  return keywords.length > 0 ? hits / keywords.length : 0;
}

/** テキストがいずれかのキーワードを含むか（部分一致） */
export function matchesAny(text, keywords) {
  const lower = text.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

/** 案件テキストからキーワードを抽出 */
export function extractKeywords(request) {
  // 既知の部材カテゴリ語
  const categoryWords = [
    'パネル', '壁', 'フレーム', '骨組み', '床', 'カーペット', 'フロア',
    '照明', 'LED', 'ライト', 'サイン', 'サイネージ', '看板', 'グラフィック',
    '家具', 'テーブル', 'カウンター', 'シェルフ', '椅子', 'スツール', 'ラック',
    '電気', '配線', '電源', 'ケーブル',
    'オプション', '設営', '撤去', '運送', 'デザイン', '保管',
  ];
  const lower = request.toLowerCase();
  const found = [];
  for (const w of categoryWords) {
    if (lower.includes(w.toLowerCase())) found.push(w);
  }

  // 小間サイズ: "3m×3m", "3×3m", "3m x 3m", "6x6" など
  const sizeMatch = request.match(/(\d+(?:\.\d+)?)\s*m?\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*m?/);
  if (sizeMatch) found.push('booth_size');

  // 防炎・消防
  if (/防炎|消防|防火|消火/.test(request)) found.push('fire_safety');

  return [...new Set(found)];
}

/** 選択カタログをテキストにする（必要品目だけ参照案） */
export function serializeSelectedCatalog(catalog) {
  const parts = [];
  parts.push(`# 展示会ブース部材カタログ（選択）v${catalog.meta.version}`);
  parts.push(`必要な品目のみ抽出 — ${catalog.meta.description}`);
  parts.push('');

  for (const cat of catalog.categories) {
    parts.push(`## ${cat.name}（${cat.id}）`);
    for (const item of cat.items) {
      parts.push(
        `- ${item.code} ${item.name} @${item.price}円/${item.unit} ${item.weight_kg}kg` +
          (item.fire_rated ? ' 防炎' : '')
      );
    }
    parts.push('');
  }

  if (catalog.fireSafety) {
    parts.push('## 消防・安全情報');
    parts.push(`必要書類: ${catalog.fireSafety.requiredItems.join('、')}`);
    if (catalog.fireSafety.notes) parts.push(`備考: ${catalog.fireSafety.notes}`);
  }

  return parts.join('\n');
}

/** 案件のプロンプト本文を作る */
export function buildProposalPrompt(request) {
  return (
    `以下の展示会ブースの提案を作成してください。\n\n` +
    `【案件概要】\n${request}\n\n` +
    `【部材カタログ】\n以下から適切な部材を選び、提案に必要な数量と合計金額を算出してください。\n`
  );
}

// ───────────────────────────────────────────────────────────────
// 4. 比較計算
// ───────────────────────────────────────────────────────────────

export function compareApproaches(catalog, request, opts = {}) {
  const charsPerToken = opts.charsPerToken ?? 2.5;

  // プロンプト定型部分
  const promptBase = buildProposalPrompt(request);

  // A) 全文貼り付け
  const fullCatalogText = serializeFullCatalog(catalog);
  const promptFull = promptBase + fullCatalogText;
  const tokensFull = estimateTokens(promptFull, charsPerToken);
  const charsFull = promptFull.length;

  // B) 必要品目だけ
  const selected = selectRelevantItems(catalog, request);
  const selectedCatalogText = serializeSelectedCatalog(selected);
  const promptSelected = promptBase + selectedCatalogText;
  const tokensSelected = estimateTokens(promptSelected, charsPerToken);
  const charsSelected = promptSelected.length;

  // カタログ部分だけの比較
  const tokensCatalogFull = estimateTokens(fullCatalogText, charsPerToken);
  const tokensCatalogSelected = estimateTokens(selectedCatalogText, charsPerToken);

  // 削減率
  const reduction = tokensFull > 0
    ? ((1 - tokensSelected / tokensFull) * 100).toFixed(1)
    : '0.0';

  const selectedCategories = selected.categories.map((c) => c.name);
  const fullItemCount = catalog.categories.reduce((s, c) => s + c.items.length, 0);
  const selectedItemCount = selected.categories.reduce((s, c) => s + c.items.length, 0);

  return {
    request,
    fullCatalog: {
      label: 'A) 全文貼り付け',
      characters: charsFull,
      tokens: tokensFull,
      catalogChars: fullCatalogText.length,
      catalogTokens: tokensCatalogFull,
      itemCount: fullItemCount,
    },
    selectedCatalog: {
      label: 'B) 必要品目だけ参照',
      characters: charsSelected,
      tokens: tokensSelected,
      catalogChars: selectedCatalogText.length,
      catalogTokens: tokensCatalogSelected,
      itemCount: selectedItemCount,
      selectedCategories,
    },
    reduction: {
      percentage: reduction,
      savedTokens: tokensFull - tokensSelected,
      ratio: `${tokensSelected} / ${tokensFull}`,
    },
    // 投稿の数値（150K→2K, 98.7%）との比較
    benchmark: {
      claimTokensFrom: 150000,
      claimTokensTo: 2000,
      claimReduction: 98.7,
      matchRate:
        tokensFull > 0
          ? `${((1 - tokensSelected / tokensFull) / 0.987 * 100).toFixed(0)}%`
          : 'N/A',
    },
  };
}

// ───────────────────────────────────────────────────────────────
// 5. 表示
// ───────────────────────────────────────────────────────────────

export function formatComparison(result, format = 'markdown') {
  if (format === 'json') return JSON.stringify(result, null, 2);

  const lines = [];
  lines.push('# X-0115 カタログ肥大比較: 全文貼り付け vs 必要品目だけ参照');
  lines.push('');
  lines.push(`**案件**: ${result.request.slice(0, 80)}${result.request.length > 80 ? '…' : ''}`);
  lines.push('');
  lines.push('| 指標 | A) 全文貼り付け | B) 必要品目だけ参照 | 削減率 |');
  lines.push('|---|---|---|---|');
  lines.push(
    `| カタログ文字数 | ${result.fullCatalog.catalogChars.toLocaleString()} | ${result.selectedCatalog.catalogChars.toLocaleString()} | ${result.reduction.percentage}% |`
  );
  lines.push(
    `| 推定トークン数（カタログ部） | ${result.fullCatalog.catalogTokens.toLocaleString()} | ${result.selectedCatalog.catalogTokens.toLocaleString()} | ${result.reduction.percentage}% |`
  );
  lines.push(
    `| プロンプト全体トークン数 | ${result.fullCatalog.tokens.toLocaleString()} | ${result.selectedCatalog.tokens.toLocaleString()} | ${result.reduction.percentage}% |`
  );
  lines.push(
    `| 使用品目数 | ${result.fullCatalog.itemCount} | ${result.selectedCatalog.itemCount} | — |`
  );
  lines.push('');
  lines.push('## 削減結果');
  lines.push(`- トークン: ${result.reduction.ratio}`);
  lines.push(`- 削減率: ${result.reduction.percentage}%（${result.reduction.savedTokens.toLocaleString()} トークン削減）`);
  lines.push(`- 選択されたカテゴリ: ${result.selectedCatalog.selectedCategories.join('、') || '（該当なし）'}`);
  lines.push('');
  lines.push('## 投稿ベンチマーク比較');
  lines.push(`- 投稿の主張: 150,000トークン → 2,000トークン（98.7%削減）`);
  lines.push(`- 本ツール実測: ${result.fullCatalog.tokens.toLocaleString()} → ${result.selectedCatalog.tokens.toLocaleString()}（${result.reduction.percentage}%削減）`);
  lines.push(`- ベンチマーク一致率: ${result.benchmark.matchRate}`);
  lines.push('');

  if (result.selectedCatalog.selectedCategories.length === 0) {
    lines.push('⚠️ キーワードが抽出できませんでした。案件テキストに部材カテゴリ名（パネル・照明など）を入れてください。');
    lines.push('');
  }

  lines.push('## 考察');
  const ratio = result.fullCatalog.tokens / Math.max(1, result.selectedCatalog.tokens);
  lines.push(
    `必要品目だけ参照することで約 ${ratio.toFixed(1)} 倍（${result.reduction.percentage}%削減）のトークン削減効果。` +
      `カタログが大きいほど効果は顕著になる。`
  );
  lines.push(
    `投稿（98.7%）ほどの削減率に達するには、カタログのさらに大部分を除外できる` +
      `（＝案件が特定カテゴリに強く絞られている）必要がある。`
  );
  lines.push('');

  return lines.join('\n');
}

// ───────────────────────────────────────────────────────────────
// 6. CLI
// ───────────────────────────────────────────────────────────────

const DEFAULT_REQUEST =
  '3m×3m小間の展示会ブース。パネル壁面4枚（1800×2400mm）、LED照明4台、' +
  'カウンター什器1台（1200mm）、カーペットタイル（グレー）30枚、' +
  'デジタルサイネージ43インチ1台、設営費・撤去費込み。' +
  '消防法対応（防炎素材使用）。予算80万円以内。';

const SAMPLE_REQUESTS = [
  {
    id: 'simple_booth',
    label: '簡易ブース（3m×3m）',
    request:
      '3m×3m小間。パネル壁4枚（1800×2400mm）、カウンター1台、LEDスポット2台、' +
      'カーペットタイル20枚。設営・撤去込み。予算50万円。',
  },
  {
    id: 'island_booth',
    label: 'アイランドブース（6m×6m）',
    request:
      '6m×6mアイランド小間。アルミパネル壁面8枚（1800×2400mm）、' +
      'アルミトラス天井構造、LEDライン照明12本、カウンター什器2台（1800mm）、' +
      'デジタルサイネージ55インチ2台、バーカウンター1台、' +
      'カーペットタイル100枚、分電盤30A。設営・撤去・運送込み。' +
      '消防法対応（防炎素材）。予算250万円。',
  },
  {
    id: 'minimal_booth',
    label: '最小ブース（パネルのみ）',
    request:
      '2m×2m小間。パネル壁3枚（900×1800mm）、折りたたみテーブル1台。' +
      '設営費込み。予算15万円。',
  },
];

function printHelp() {
  console.log(`x0115-catalog-token-compare — X-0115 カタログ肥大比較ツール

使い方:
  node tools/x0115-catalog-token-compare.mjs --demo
  node tools/x0115-catalog-token-compare.mjs --cases cases.json [--format json]
  node tools/x0115-catalog-token-compare.mjs --tokenize <text>
  node tools/x0115-catalog-token-compare.mjs --help

オプション:
  --demo            デフォルト案件と3サンプル案件を比較
  --cases <file>    案件JSONファイル（配列の各 {id, label, request}）
  --tokenize <text> テキストのトークン数を推定
  --format          markdown | json（既定 markdown）
  --chars-per-token 文字/トークン比率（既定 2.5、日本語混在）
  --help            このヘルプ

比較:
  A) 全文貼り付け: カタログ全97品目をプロンプトに含める
  B) 必要品目だけ: 案件キーワードに合うカテゴリのみ抽出（平均20〜50品目）`);
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name, def) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };

  if (args.includes('--help') || args.length === 0) {
    printHelp();
    process.exit(args.length === 0 ? 2 : 0);
  }

  const format = opt('--format', 'markdown');
  const charsPerToken = Number(opt('--chars-per-token', '2.5'));

  // --tokenize: 単体のテキストトークン推定
  if (args.includes('--tokenize')) {
    const text = opt('--tokenize', '');
    if (!text) {
      console.error('--tokenize にはテキストが必要です');
      process.exit(2);
    }
    const tokens = estimateTokens(text, charsPerToken);
    console.log(`文字数: ${text.length}`);
    console.log(`推定トークン数: ${tokens}（${charsPerToken} 文字/トークン）`);
    return;
  }

  const catalog = loadCatalog();

  // --demo: デフォルト案件 + 3サンプル
  if (args.includes('--demo')) {
    const allRequests = [
      { id: 'default', label: 'デフォルト案件', request: DEFAULT_REQUEST },
      ...SAMPLE_REQUESTS,
    ];
    const results = allRequests.map((r) => ({
      id: r.id,
      label: r.label,
      result: compareApproaches(catalog, r.request, { charsPerToken }),
    }));

    if (format === 'json') {
      console.log(JSON.stringify(results, null, 2));
    } else {
      for (const r of results) {
        console.log(formatComparison(r.result, format));
        console.log('---');
      }
      // 集計表
      console.log('## 全案件集計');
      console.log('');
      console.log('| 案件 | 全文トークン | 選択トークン | 削減率 | 選択カテゴリ数 |');
      console.log('|---|---|---|---|---|');
      for (const r of results) {
        const f = r.result.fullCatalog;
        const s = r.result.selectedCatalog;
        console.log(
          `| ${r.label} | ${f.tokens.toLocaleString()} | ${s.tokens.toLocaleString()} | ${r.result.reduction.percentage}% | ${s.selectedCategories.length} |`
        );
      }
      const avgReduction =
        results.reduce((sum, r) => sum + parseFloat(r.result.reduction.percentage), 0) /
        results.length;
      console.log('');
      console.log(`平均削減率: ${avgReduction.toFixed(1)}%`);
      console.log('');
      console.log('## 結論');
      console.log(
        `カタログ全文（${catalog.categories.reduce((s, c) => s + c.items.length, 0)}品目）を毎回貼るのではなく、` +
          `案件から必要な品目だけを抽出することで、平均 ${avgReduction.toFixed(1)}% のトークンを削減できる。` +
          `投稿の主張（98.7% = 150K→2K）に近づくには、カタログがさらに大規模（数千品目）で、` +
          `かつ案件がごく一部のカテゴリだけを参照する状況が必要。`
      );
    }
    return;
  }

  // --cases: 外部JSONファイル
  const casesFile = opt('--cases', '');
  if (casesFile) {
    const cases = JSON.parse(fs.readFileSync(casesFile, 'utf8'));
    const results = cases.map((c) => ({
      id: c.id,
      label: c.label,
      result: compareApproaches(catalog, c.request, { charsPerToken }),
    }));
    const text =
      format === 'json'
        ? JSON.stringify(results, null, 2)
        : results.map((r) => formatComparison(r.result, format)).join('\n---\n');
    console.log(text);
    return;
  }

  console.error('不明な引数です。--help を参照してください。');
  process.exit(2);
}

if (isEntry(import.meta.url)) {
  main();
}