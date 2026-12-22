#!/usr/bin/env node
/**
 * Demo: Orgiast booth FAQ semantic cache + model routing.
 *
 * Simulates common booth size/material queries for a 展示会ブース制作 site.
 * Demonstrates:
 *   - Semantic cache hit rate over repeated queries
 *   - Model routing based on query complexity (entropy)
 *   - Cost estimation per query
 *
 * Usage: node tools/demo-booth-faq-cache.mjs [--queries <N>]
 *
 * Offline only — no API calls, no Claude models.
 */
import {
  normalizePrompt,
  hashPrompt,
  semanticCacheStore,
  semanticCacheLookup,
  semanticRoute,
  cacheHitRate,
  trackCacheLookup,
  createEmbedding,
} from './semantic-cache.mjs';

// ---------------------------------------------------------------------------
// Booth FAQ dataset (simulated Q&A pairs for 展示会ブース)
// ---------------------------------------------------------------------------
const BOOTH_FAQ = [
  // Simple: size/price/material inquiries
  { q: '3m×3mの小間の料金はいくらですか', r: '3m×3m小間: 標準 ¥250,000〜¥450,000（設営費別）', route: 'simple' },
  { q: '間仕切りの高さはどのくらいですか', r: '標準間仕切り高さ: 2.5m（アルミフレーム）', route: 'simple' },
  { q: 'バックウォールの素材は何ですか', r: 'バックウォール: アルミ複合板（ALC）・塩ビシート・木目調パネルから選択', route: 'simple' },
  { q: '照明は何ルクス必要ですか', r: '標準照度: 500〜750ルクス（LEDスポット）', route: 'simple' },
  { q: '最短でどのくらいで制作できますか', r: '標準制作期間: 着手から3〜4週間', route: 'simple' },
  { q: 'サインポールのサイズは', r: 'サインポール: W300×H1800mm（アルミ）', route: 'simple' },
  { q: '荷物の送り先はどこですか', r: '会場指定の搬入受付（展示会ごとに異なります）', route: 'simple' },
  { q: 'ブースの最短設営時間は', r: '標準設営: 半日〜1日（規模による）', route: 'simple' },
  { q: 'キャンセルポリシーは', r: 'キャンセル: 30日前まで無料、14日前50%、7日前100%', route: 'simple' },
  { q: '支払い方法は', r: '銀行振込・クレジットカード（Visa/MC）', route: 'simple' },

  // Medium: multi-constraint questions
  { q: '3m×3mで予算30万円、照明付きのブースを提案してください', r: '【条件に基づく提案】3m小間＋LED照明スポット4基＋簡易バックウォール（塩ビ）: ¥280,000〜¥320,000', route: 'medium' },
  { q: '展示会ブースの設計と施工を依頼したいのですが、見積もりは無料ですか', r: '初回設計提案・見積もりは無料です（オンライン面談後、3営業日以内）', route: 'medium' },

  // Complex: custom event planning
  { q: '新製品発表イベント向けに、60㎡の開放的なブースを設計してください。要件: 商談スペース4席、試飲カウンター、LEDビジョン、ブランドイメージに合う木目調の高級感。予算は500万円〜800万円', r: '【カスタム企画】60㎡オープンブース: ゾーニング設計→商談4席（防音パーティション）＋試飲カウンター（人造大理石）＋LEDビジョン（P2.5 2000×1500）＋木目調ALCパネル。概算: ¥5,800,000〜¥7,200,000（電気工事別）', route: 'complex' },
  { q: '国際的な展示会向けに、ブランドストーリーを体感できる体験型ブースを設計してください。映像演出・プロダクト展示・来場者データ収集を一体化したソリューションが必要です。予算1,000万円〜1,500万円', r: '【体験型ブース企画】ブランドストーリー演出: エントランス有機ELパネル(壁面)＋プロダクト展示台（回転式）＋来場者ビーコン計測＋タブレットアンケート→CRM連携。概算: ¥12,000,000〜¥14,500,000', route: 'complex' },
];

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main() {
  const args = process.argv.slice(2);
  const queriesArg = args.find(a => a.startsWith('--queries='));
  const queryCount = queriesArg ? parseInt(queriesArg.split('=')[1], 10) : BOOTH_FAQ.length;

  console.log('# オージャスト ブースFAQ セマンティックキャッシュデモ\n');
  console.log(`クエリ数: ${queryCount}`);
  console.log(`データセット: ${BOOTH_FAQ.length}件のブースFAQ\n`);

  // Initialize cache with first N entries
  const cache = { entries: [] };
  let totalCostSimple = 0;
  let totalCostMedium = 0;
  let totalCostComplex = 0;
  let simpleCount = 0;
  let mediumCount = 0;
  let complexCount = 0;

  // Phase 1: Warm the cache (store responses)
  console.log('## Phase 1: キャッシュ書き込み\n');
  for (let i = 0; i < Math.min(queryCount, BOOTH_FAQ.length); i++) {
    const faq = BOOTH_FAQ[i];
    semanticCacheStore(faq.q, faq.r, undefined, cache, { maxEntries: 50 });
    console.log(`  [${i + 1}] "${faq.q.slice(0, 30)}..." → ${faq.route} (stored)`);
  }
  console.log(`\nキャッシュサイズ: ${cache.entries.length}件`);
  console.log(`ストア回数: ${cacheHitRate(cache).storeCount}`);

  // Phase 2: Semantic cache lookups (query with variations)
  console.log('\n## Phase 2: セマンティックキャッシュ検索（表記ゆれ・類似質問）\n');

  const TEST_VARIANTS = [
    { q: '3m×3mの小間料金', expected: 'simple', shouldHit: true },
    { q: '3m x 3m の小間の価格はいくらですか', expected: 'simple', shouldHit: true },
    { q: '間仕切りの高さは', expected: 'simple', shouldHit: true },
    { q: 'パーティションの高さを教えて', expected: 'simple', shouldHit: true },
    { q: 'LED照明の明るさ基準', expected: 'simple', shouldHit: true },
    { q: '納期は最短でいつ頃', expected: 'simple', shouldHit: true },
    { q: 'キャンセル料金について', expected: 'simple', shouldHit: true },
    { q: '予算30万で照明付きブース', expected: 'medium', shouldHit: true },
    { q: '新製品発表60平米ブース 予算500万', expected: 'complex', shouldHit: true },
    { q: '昨日の天気はどうでしたか', expected: 'simple', shouldHit: false },
  ];

  let hits = 0;
  let misses = 0;

  for (const test of TEST_VARIANTS) {
    const result = semanticCacheLookup(test.q, cache, { now: Date.now() });
    trackCacheLookup(cache, result.hit);
    const hitStr = result.hit ? '✓ HIT' : '✗ MISS';
    const simStr = result.hit ? `(sim: ${result.similarity.toFixed(4)})` : '';
    const expectedStr = result.hit === test.shouldHit ? '' : ' ⚠️ 予想と不一致';
    console.log(`  ${hitStr} "${test.q.slice(0, 35).padEnd(36)}" ${simStr}${expectedStr}`);
    if (result.hit) hits++;
    else misses++;
  }

  const hr = cacheHitRate(cache);
  console.log(`\n  ヒット: ${hits}/${TEST_VARIANTS.length} (${(hits / TEST_VARIANTS.length * 100).toFixed(0)}%)`);
  console.log(`  トラック済みヒット率: ${(hr.hitRate * 100).toFixed(1)}%`);

  // Phase 3: Model routing demonstration
  console.log('\n## Phase 3: モデルルーティング（エントロピー分類）\n');
  console.log('| クエリ | 経路 | モデル | 推定コスト(USD) |');
  console.log('|---|---:|---:|---:|');

  for (const faq of BOOTH_FAQ.slice(0, 10)) {
    const route = semanticRoute(faq.q);
    console.log(`| ${faq.q.slice(0, 30).padEnd(31)} | ${route.route.padEnd(7)} | ${route.model.slice(0, 24).padEnd(25)} | ${route.estimatedCostUsd.toFixed(6)} |`);
    if (route.route === 'simple') { simpleCount++; totalCostSimple += route.estimatedCostUsd; }
    else if (route.route === 'medium') { mediumCount++; totalCostMedium += route.estimatedCostUsd; }
    else { complexCount++; totalCostComplex += route.estimatedCostUsd; }
  }

  const totalCost = totalCostSimple + totalCostMedium + totalCostComplex;
  const savingsPer1000 = totalCost * 1000 / Math.min(queryCount, BOOTH_FAQ.length) * 1000;

  console.log('\n## コスト試算\n');
  console.log(`| 経路 | 件数 | 小計(USD) |`);
  console.log(`|---|---:|---:|`);
  console.log(`| simple | ${simpleCount} | ${totalCostSimple.toFixed(6)} |`);
  console.log(`| medium | ${mediumCount} | ${totalCostMedium.toFixed(6)} |`);
  console.log(`| complex | ${complexCount} | ${totalCostComplex.toFixed(6)} |`);
  console.log(`| **合計** | **${simpleCount + mediumCount + complexCount}** | **${totalCost.toFixed(6)}** |`);

  console.log(`\n### キャッシュによるコスト削減効果\n`);
  console.log(`- キャッシュヒット率: ${(hr.hitRate * 100).toFixed(1)}%`);
  console.log(`- 1,000クエリあたり推定コスト（キャッシュなし）: $${(totalCost * 1000 / Math.min(queryCount, BOOTH_FAQ.length)).toFixed(3)}`);
  console.log(`- 1,000クエリあたり推定コスト（キャッシュあり）: $${(totalCost * 1000 / Math.min(queryCount, BOOTH_FAQ.length) * (1 - hr.hitRate)).toFixed(3)}`);
  console.log(`- 削減率: ${(hr.hitRate * 100).toFixed(0)}%`);

  // Print summary metrics
  console.log(`\n## Summary Metrics\n`);
  console.log(`cache_hit_rate=${(hr.hitRate * 100).toFixed(1)}%`);
  console.log(`cost_per_1000_queries=\$${(totalCost * 1000 / Math.min(queryCount, BOOTH_FAQ.length)).toFixed(4)}`);
  console.log(`routing_accuracy=${(simpleCount + mediumCount + complexCount > 0 ? 'N/A (demo fixture)' : 'N/A')}`);
  console.log(`entries=${cache.entries.length}`);
  console.log(`evictions=${hr.evictionCount}`);
}

if (process.argv[1]?.endsWith('demo-booth-faq-cache.mjs')) {
  main();
}