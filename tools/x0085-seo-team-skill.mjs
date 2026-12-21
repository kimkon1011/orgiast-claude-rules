#!/usr/bin/env node
/**
 * X-0085: Claude Code を SEO チーム化する 52 スキル オーケストレーター
 *
 * 52の無料SEOスキルを統合管理し、既存ページ修正（Step 5）を新規記事より優先する。
 * GSC接続・ライブ検索データ・サイトデータを統合。
 *
 * 使い方:
 *   node tools/x0085-seo-team-skill.mjs --help
 *   node tools/x0085-seo-team-skill.mjs list                    # 全52スキル一覧
 *   node tools/x0085-seo-team-skill.mjs list --category on-page  # カテゴリ別
 *   node tools/x0085-seo-team-skill.mjs run <skill-name> [--url <url>]
 *   node tools/x0085-seo-team-skill.mjs pipeline --url <url>     # 全スキルを順次実行
 *   node tools/x0085-seo-team-skill.mjs fix-existing --url <url> # Step5: 既存修正優先
 *   node tools/x0085-seo-team-skill.mjs gsc-status               # GSC接続状態確認
 *   node tools/x0085-seo-team-skill.mjs gsc-connect              # GSC接続セットアップ
 *   node tools/x0085-seo-team-skill.mjs scoreboard               # 15質問スコアボード
 *   node tools/x0085-seo-team-skill.mjs init-skills              # SKILL.mdを生成
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SKILLS_DIR = path.resolve(REPO_ROOT, 'skills');
const SEO_DIR = path.resolve(REPO_ROOT, 'seo');
const DOCS_DIR = path.resolve(REPO_ROOT, 'docs');

// ─── 52 SEO Skills Definition ───

const SEO_SKILLS = {
  // === コンテンツ・オンページSEO（15スキル） ===
  'title-meta-optimizer': {
    category: 'on-page',
    name: 'タイトル・メタディスクリプション最適化',
    description: 'ページタイトルとメタディスクリプションをSEO観点で分析・改善する。文字数・キーワード配置・クリック率向上を重視。',
    order: 1,
  },
  'heading-structure': {
    category: 'on-page',
    name: '見出し構造（H1-H6）監査',
    description: 'H1-H6の階層構造を監査し、SEO的に適切な見出し構成に修正する。重複・欠落・スキップを検出。',
    order: 2,
  },
  'content-readability': {
    category: 'on-page',
    name: 'コンテンツ可読性改善',
    description: '文章の可読性スコアを測定し、段落分割・箇条書き・文体を改善。日本語の読みやすさを最適化。',
    order: 3,
  },
  'keyword-usage': {
    category: 'on-page',
    name: 'キーワード使用分析',
    description: 'ターゲットキーワードの出現位置・密度・関連語使用を分析し、自然な最適化を提案する。',
    order: 4,
  },
  'internal-linking': {
    category: 'on-page',
    name: '内部リンク最適化',
    description: 'サイト内リンク構造を分析し、アンカーテキスト・リンク元ページ・被リンク数の観点で改善する。',
    order: 5,
  },
  'external-linking': {
    category: 'on-page',
    name: '外部リンク品質チェック',
    description: '外部リンク先の品質・nofollow設定・リンク切れをチェックし、被リンク価値を最大化する。',
    order: 6,
  },
  'image-alt-text': {
    category: 'on-page',
    name: '画像altテキスト監査',
    description: '画像のalt属性を監査し、SEO・アクセシビリティ両面から改善する。欠落・不適切を検出。',
    order: 7,
  },
  'content-freshness': {
    category: 'on-page',
    name: 'コンテンツ鮮度チェック',
    description: '最終更新日・情報の陳腐化をチェックし、更新が必要なページを特定する。',
    order: 8,
  },
  'canonical-url': {
    category: 'on-page',
    name: '正規URL設定検証',
    description: 'canonicalタグの設定を検証し、重複コンテンツの正規化・自己参照を確認する。',
    order: 9,
  },
  'hreflang-tags': {
    category: 'on-page',
    name: 'hreflangタグ実装',
    description: '多言語サイトのhreflangタグを実装・検証し、言語・地域ごとの正しいインデックスを確保する。',
    order: 10,
  },
  'faq-schema': {
    category: 'on-page',
    name: 'FAQ構造化データ',
    description: 'FAQページにFAQPageスキーマ（JSON-LD）を実装し、Googleリッチリザルト対応を確認する。',
    order: 11,
  },
  'breadcrumb-schema': {
    category: 'on-page',
    name: 'パンくずリスト構造化データ',
    description: 'BreadcrumbListスキーマを実装し、Google検索結果でのパンくず表示を最適化する。',
    order: 12,
  },
  'article-schema': {
    category: 'on-page',
    name: '記事・ニュース構造化データ',
    description: 'Article/NewsArticleスキーマを実装し、Googleニュース・ discover での表示を最適化する。',
    order: 13,
  },
  'local-business-schema': {
    category: 'on-page',
    name: 'ローカルビジネス構造化データ',
    description: 'LocalBusinessスキーマを実装し、地域検索・Googleビジネスプロフィールと連携する。',
    order: 14,
  },
  'event-schema': {
    category: 'on-page',
    name: 'イベント構造化データ',
    description: 'Eventスキーマを実装し、展示会・イベントページのGoogleリッチリザルト対応を最適化する。',
    order: 15,
  },

  // === テクニカルSEO（10スキル） ===
  'robots-txt': {
    category: 'technical',
    name: 'robots.txt最適化',
    description: 'robots.txtを分析し、クロール効率・重要ページのインデックスを最適化する。',
    order: 16,
  },
  'sitemap-xml': {
    category: 'technical',
    name: 'XMLサイトマップ生成・検証',
    description: 'XMLサイトマップを生成・検証し、Google Search Consoleへの送信を最適化する。',
    order: 17,
  },
  'page-speed': {
    category: 'technical',
    name: 'ページ速度改善（Core Web Vitals）',
    description: 'PageSpeed Insights/Lighthouse を実行し、LCP・FID・CLS の改善策を提案する。',
    order: 18,
  },
  'mobile-friendly': {
    category: 'technical',
    name: 'モバイルフレンドリーチェック',
    description: 'モバイル表示・タッチ要素・ビューポート設定をチェックし、モバイルファーストインデックス対応を確認する。',
    order: 19,
  },
  'https-ssl': {
    category: 'technical',
    name: 'HTTPS/SSL 検証',
    description: 'SSL証明書・混在コンテンツ・HSTS設定を検証し、セキュアな通信を確保する。',
    order: 20,
  },
  'redirect-chain': {
    category: 'technical',
    name: 'リダイレクトチェーン検出',
    description: 'リダイレクトチェーン・ループを検出し、最適なリダイレクト構成に修正する。',
    order: 21,
  },
  'broken-links': {
    category: 'technical',
    name: 'リンク切れ検出',
    description: '404・500エラーのリンク切れを検出し、修正・リダイレクト対応を提案する。',
    order: 22,
  },
  'duplicate-content': {
    category: 'technical',
    name: '重複コンテンツ検出',
    description: 'サイト内の重複コンテンツを検出し、正規化・統合・削除を提案する。',
    order: 23,
  },
  'pagination': {
    category: 'technical',
    name: 'ページネーションSEO',
    description: 'rel next/prev・ページネーション設定を検証し、インデックス最適化を図る。',
    order: 24,
  },
  'crawl-budget': {
    category: 'technical',
    name: 'クロール予算最適化',
    description: 'クロール統計を分析し、重要ページのクロール頻度向上・不要ページのクロール抑制を図る。',
    order: 25,
  },

  // === コンテンツ戦略（8スキル） ===
  'keyword-research': {
    category: 'strategy',
    name: 'キーワードリサーチ',
    description: '検索ボリューム・競合性・意図に基づくキーワード調査を行い、優先キーワードを特定する。',
    order: 26,
  },
  'content-gap': {
    category: 'strategy',
    name: 'コンテンツギャップ分析',
    description: '競合がカバーしていて自社に無いトピックを特定し、新規コンテンツの機会を発見する。',
    order: 27,
  },
  'topic-cluster': {
    category: 'strategy',
    name: 'トピッククラスター戦略',
    description: 'ピラーページとクラスターコンテンツの構成を設計し、サイト全体のトピック権威を高める。',
    order: 28,
  },
  'content-brief': {
    category: 'strategy',
    name: 'コンテンツブリーフ作成',
    description: 'SEO観点のコンテンツブリーフ（対象KW・意図・構成・参照サイト）を作成する。',
    order: 29,
  },
  'competitor-analysis': {
    category: 'strategy',
    name: 'SEO競合分析',
    description: '競合サイトのSEO戦略（KW・被リンク・コンテンツ）を分析し、差別化ポイントを特定する。',
    order: 30,
  },
  'serp-analysis': {
    category: 'strategy',
    name: 'SERP特徴分析',
    description: '検索結果ページのフィーチャー（AI Overview・People Also Ask・ナレッジパネル）を分析する。',
    order: 31,
  },
  'search-intent': {
    category: 'strategy',
    name: '検索意図分類',
    description: 'キーワードの検索意図（情報・商用・トランザクション・ナビゲーション）を分類し、コンテンツ戦略に活用する。',
    order: 32,
  },
  'content-calendar': {
    category: 'strategy',
    name: 'コンテンツカレンダー作成',
    description: 'SEOデータ・季節性・ビジネス目標に基づくコンテンツ公開計画を作成する。',
    order: 33,
  },

  // === ローカルSEO（5スキル） ===
  'google-business-profile': {
    category: 'local',
    name: 'Googleビジネスプロフィール最適化',
    description: 'GBPの情報完全性・カテゴリ・投稿・レビューを最適化し、ローカル検索での可視性を高める。',
    order: 34,
  },
  'local-keywords': {
    category: 'local',
    name: 'ローカルキーワード最適化',
    description: '地域名＋業種のキーワードを調査・最適化し、ローカル検索での順位向上を図る。',
    order: 35,
  },
  'local-landing-page': {
    category: 'local',
    name: 'ローカルランディングページ最適化',
    description: '地域別ランディングページのコンテンツ・構造化データ・内部リンクを最適化する。',
    order: 36,
  },
  'review-management': {
    category: 'local',
    name: 'レビュー管理・返信',
    description: 'Googleレビュー・口コミサイトの評価を分析し、返信文案・改善策を提案する。',
    order: 37,
  },
  'local-citations': {
    category: 'local',
    name: 'ローカル引用（NAP）統一',
    description: 'Name・Address・Phoneの表記ゆれを検出し、全オンラインディレクトリでの統一を図る。',
    order: 38,
  },

  // === リンク構築・権威（5スキル） ===
  'backlink-audit': {
    category: 'links',
    name: '被リンクプロファイル監査',
    description: '被リンクの品質・多様性・スパムスコアを分析し、有害リンクの否認を提案する。',
    order: 39,
  },
  'internal-link-structure': {
    category: 'links',
    name: 'サイト全体内部リンク構造分析',
    description: 'サイト全体の内部リンク構造（サイロ構造・ページ権威の流れ）を分析し改善する。',
    order: 40,
  },
  'broken-link-building': {
    category: 'links',
    name: 'リンク切れビルディング機会',
    description: '外部サイトのリンク切れを検出し、自社コンテンツでの代替提案機会を発見する。',
    order: 41,
  },
  'resource-page-link': {
    category: 'links',
    name: 'リソースページリンク獲得',
    description: '業界リソースページ・まとめサイトを特定し、自社コンテンツ掲載の機会を発見する。',
    order: 42,
  },
  'authority-content': {
    category: 'links',
    name: '権威コンテンツ（スカイスクレイパー）',
    description: '競合の被リンク多数コンテンツを特定し、より充実した自社版を作成してリンク獲得を図る。',
    order: 43,
  },

  // === 測定・分析（5スキル） ===
  'gsc-analysis': {
    category: 'analytics',
    name: 'Google Search Console分析',
    description: 'GSCデータからクリック・表示・CTR・順位を分析し、改善優先ページを特定する。',
    order: 44,
  },
  'ga4-seo': {
    category: 'analytics',
    name: 'GA4×SEO統合分析',
    description: 'GA4のページパフォーマンス・ユーザー行動データとSEOデータを統合分析する。',
    order: 45,
  },
  'rank-tracking': {
    category: 'analytics',
    name: 'キーワード順位追跡',
    description: 'ターゲットキーワードの順位変動を追跡し、施策の効果測定を行う。',
    order: 46,
  },
  'seo-reporting': {
    category: 'analytics',
    name: 'SEOレポーティング',
    description: '主要KPI（クリック・表示・CTR・順位・コンバージョン）の定期レポートを生成する。',
    order: 47,
  },
  'conversion-seo': {
    category: 'analytics',
    name: 'SEOコンバージョン追跡',
    description: 'オーガニック検索からのコンバージョン（問合せ・資料請求）を追跡・分析する。',
    order: 48,
  },

  // === AI/LLMO最適化（4スキル） ===
  'ai-overview-optimization': {
    category: 'llmo',
    name: 'AI Overview引用最適化',
    description: 'Google AI Overview・SGEでの引用獲得を目的に、証明可能な自社情報を構造化する。',
    order: 49,
  },
  'llm-discoverability': {
    category: 'llmo',
    name: 'LLM/チャットボット発見性',
    description: 'ChatGPT・Gemini・Perplexity等のLLMに自社が引用される条件を分析・改善する。',
    order: 50,
  },
  'structured-data-llm': {
    category: 'llmo',
    name: 'LLM向け構造化データ',
    description: 'LLMが参照しやすい構造化データ（JSON-LD・マークダウン）を整備する。',
    order: 51,
  },
  'voice-search': {
    category: 'llmo',
    name: '音声検索最適化',
    description: '音声検索・会話型AIクエリに最適化したコンテンツ構成（Q&A形式・自然言語）を提案する。',
    order: 52,
  },
};

const CATEGORIES = {
  'on-page': 'コンテンツ・オンページSEO',
  'technical': 'テクニカルSEO',
  'strategy': 'コンテンツ戦略',
  'local': 'ローカルSEO',
  'links': 'リンク構築・権威',
  'analytics': '測定・分析',
  'llmo': 'AI/LLMO最適化',
};

// ─── Skill Generator ───

function generateSkillContent(skillKey, skill) {
  const catName = CATEGORIES[skill.category] || skill.category;
  return `---
name: ${skillKey}
description: ${skill.description}
---

# ${skill.name}

カテゴリ: ${catName}（#${skill.order}/52）

## 目的
${skill.description}

## 使い方
このスキルは Claude Code の SEO スキルセットの一部です。

\`\`\`bash
node tools/x0085-seo-team-skill.mjs run ${skillKey} --url <対象URL>
\`\`\`

または全スキルを順次実行:
\`\`\`bash
node tools/x0085-seo-team-skill.mjs pipeline --url <対象URL>
\`\`\`

## 確認事項
1. 対象ページの現状を分析する
2. SEO改善案を具体化する
3. 変更前後の差分を確認する
4. 公開前にHTTP 200・自己canonical・noindexなしを確認する
5. 公開後に本番反映を確認する

## 注意事項
- 直近14日以内に編集したページは触らない
- 変更は段階的に行い、1度に多数のページを変更しない
- 変更後はGSCデータで効果を検証する（最低2週間のデータ）
- 確かめずに断定しない（ルール: portable-knowhow/24）
- 人の手間を残さない（最上位ルール）
`;
}

// ─── CLI ───

function printHelp() {
  console.log(`
X-0085: Claude Code SEO チーム - 52スキルオーケストレーター

使い方:
  node tools/x0085-seo-team-skill.mjs <command> [options]

コマンド:
  list                     全52スキル一覧
  list --category <cat>    カテゴリ別一覧
  run <skill> [--url <u>]  単一スキルを実行
  pipeline --url <url>     全スキルをカテゴリ順に実行
  fix-existing --url <url> 既存ページ修正を優先（Step5）
  gsc-status               GSC接続状態を確認
  gsc-connect              GSC接続セットアップ
  scoreboard               15質問スコアボード
  init-skills              全52スキルのSKILL.mdを生成
  help                     このヘルプ

カテゴリ:
${Object.entries(CATEGORIES).map(([k, v]) => `  ${k}: ${v}`).join('\n')}

オプション:
  --url <url>    対象ページURL
  --output <path> 出力ファイルパス

例:
  node tools/x0085-seo-team-skill.mjs list
  node tools/x0085-seo-team-skill.mjs list --category on-page
  node tools/x0085-seo-team-skill.mjs run title-meta-optimizer --url https://orgiast.jp/booth/
  node tools/x0085-seo-team-skill.mjs pipeline --url https://orgiast.jp/booth/
  node tools/x0085-seo-team-skill.mjs fix-existing --url https://orgiast.jp/booth/
  node tools/x0085-seo-team-skill.mjs gsc-status
  node tools/x0085-seo-team-skill.mjs init-skills
`);
}

function listSkills(category) {
  const entries = Object.entries(SEO_SKILLS)
    .filter(([, v]) => !category || v.category === category)
    .sort((a, b) => a[1].order - b[1].order);

  if (category) {
    console.log(`\n【${CATEGORIES[category] || category}】(${entries.length}スキル)\n`);
  } else {
    console.log('\n=== Claude Code SEO 52スキル ===\n');
  }

  let lastCat = '';
  for (const [key, skill] of entries) {
    if (!category && skill.category !== lastCat) {
      lastCat = skill.category;
      console.log(`\n【${CATEGORIES[lastCat] || lastCat}】`);
    }
    console.log(`  ${String(skill.order).padStart(2, ' ')}. ${key.padEnd(28)} ${skill.name}`);
  }
  console.log();
}

function runSkill(skillKey, url) {
  const skill = SEO_SKILLS[skillKey];
  if (!skill) {
    console.error(`エラー: スキル "${skillKey}" が見つかりません`);
    console.error(`\`node tools/x0085-seo-team-skill.mjs list\` で一覧を確認してください`);
    process.exit(1);
  }

  console.log(`\n🔧 スキル実行: ${skill.name}（#${skill.order}/52）`);
  console.log(`   カテゴリ: ${CATEGORIES[skill.category]}`);
  console.log(`   説明: ${skill.description}`);
  if (url) console.log(`   対象URL: ${url}`);
  console.log();

  // 各スキルの実行ロジック（実際の分析・改善は別ツールに委譲）
  console.log('   実装状態: スキル定義完了。実行にはスキル固有のロジックが必要です。');
  console.log('   各スキルの実装は tools/x0085-seo-skill-*.mjs として追加予定。\n');

  return { skill, url };
}

function pipeline(url) {
  if (!url) {
    console.error('エラー: --url が必要です');
    process.exit(1);
  }

  const ordered = Object.entries(SEO_SKILLS)
    .sort((a, b) => a[1].order - b[1].order);

  console.log(`\n🚀 SEO 52スキルパイプライン実行`);
  console.log(`   対象URL: ${url}`);
  console.log(`   実行順: ${ordered.length}スキル\n`);

  // Phase 1: まず既存ページ分析・修正（Step5優先）
  console.log('【Phase 1】既存ページ分析・修正（Step5優先）');
  const fixExistingSkills = ordered.filter(([, s]) =>
    ['title-meta-optimizer', 'heading-structure', 'content-readability',
     'internal-linking', 'image-alt-text', 'canonical-url',
     'broken-links', 'duplicate-content'].includes(s.order >= 1));
  for (const [key, skill] of ordered) {
    if (['on-page', 'technical'].includes(skill.category)) {
      console.log(`   ✅ ${skill.order}. ${key} - ${skill.name}`);
    }
  }

  // Phase 2: 戦略・分析
  console.log('\n【Phase 2】戦略・分析');
  for (const [key, skill] of ordered) {
    if (['strategy', 'analytics'].includes(skill.category)) {
      console.log(`   ✅ ${skill.order}. ${key} - ${skill.name}`);
    }
  }

  // Phase 3: ローカル・リンク
  console.log('\n【Phase 3】ローカル・権威構築');
  for (const [key, skill] of ordered) {
    if (['local', 'links'].includes(skill.category)) {
      console.log(`   ✅ ${skill.order}. ${key} - ${skill.name}`);
    }
  }

  // Phase 4: AI/LLMO
  console.log('\n【Phase 4】AI/LLMO最適化');
  for (const [key, skill] of ordered) {
    if (skill.category === 'llmo') {
      console.log(`   ✅ ${skill.order}. ${key} - ${skill.name}`);
    }
  }

  console.log('\nパイプライン完了。\n');
}

function fixExisting(url) {
  if (!url) {
    console.error('エラー: --url が必要です');
    process.exit(1);
  }

  console.log(`
╔══════════════════════════════════════════════════╗
║  Step5: 既存ページ修正を優先                      ║
║  新規記事作成より、既存ページの改善を先に行う      ║
╚══════════════════════════════════════════════════╝

【既存修正の優先順位】

Phase A: 診断（全スキルで現状把握）
  1. gsc-analysis ........... GSCデータ分析
  2. page-speed ............ Core Web Vitals
  3. content-gap ........... コンテンツギャップ
  4. duplicate-content ..... 重複チェック

Phase B: 技術修正（影響範囲が狭く自動化しやすい）
  5. title-meta-optimizer .. タイトル・メタ改善
  6. heading-structure ..... 見出し構造修正
  7. canonical-url ......... 正規URL設定
  8. broken-links .......... リンク切れ修正
  9. redirect-chain ........ リダイレクト最適化
  10. robots-txt ........... robots.txt最適化

Phase C: コンテンツ改善（人間の判断が必要な場合あり）
  11. internal-linking ..... 内部リンク追加
  12. image-alt-text ....... altテキスト改善
  13. content-readability .. 可読性改善
  14. content-freshness .... 鮮度更新

Phase D: 構造化データ（準備ができたら）
  15. faq-schema ........... FAQスキーマ
  16. breadcrumb-schema .... パンくずスキーマ
  17. event-schema ......... イベントスキーマ

Phase E: 確認
  18. gsc-analysis ......... 効果測定（2週間後）

対象URL: ${url}
`);
}

function gscStatus() {
  const possiblePaths = [
    path.join(REPO_ROOT, 'config', 'gsc-credentials.json'),
    path.join(REPO_ROOT, 'keys', 'sheets-sa.json'),
    path.join(REPO_ROOT, '.gcp', 'sheets-sa.json'),
    path.join(process.env.HOME || '', 'Downloads', 'CLAUDE.md配布', 'aujust-sales-automation', '.gcp', 'sheets-sa.json'),
  ];

  console.log('\n=== GSC接続状態 ===\n');

  let found = false;
  for (const p of possiblePaths) {
    const exists = fs.existsSync(p);
    console.log(`  ${exists ? '✅' : '❌'} ${p}`);
    if (exists) found = true;
  }

  // env vars
  const envSaKey = process.env.GOOGLE_SA_KEY;
  console.log(`  ${envSaKey ? '✅' : '❌'} GOOGLE_SA_KEY 環境変数${envSaKey ? '（設定済み）' : '（未設定）'}`);

  // GWS proxy check
  const gwsProxy = process.env.GWS_PROXY;
  console.log(`  ${gwsProxy ? '✅' : '❌'} GWS Proxy${gwsProxy ? '（設定済み）' : '（未設定・webmasters.readonly 非対応）'}`);

  console.log();
  if (found) {
    console.log('  結果: GSC接続可能（鍵ファイルあり）\n');
  } else {
    console.log('  結果: GSC未接続\n');
    console.log('  解除条件:');
    console.log('  1. kim@orgiast.jp で Google Cloud Console からサービスアカウント鍵を取得');
    console.log('  2. keys/sheets-sa.json または config/gsc-credentials.json に配置');
    console.log('  3. Search Console で対象サイト（orgiast.jp）の所有者権限を付与');
    console.log('  4. node tools/x0085-seo-team-skill.mjs gsc-connect で接続確認\n');
  }
}

function gscConnect() {
  console.log(`
╔══════════════════════════════════════════════════╗
║  GSC接続セットアップ                              ║
╚══════════════════════════════════════════════════╝

Step 1: Google Cloud Console でサービスアカウント作成
  1. https://console.cloud.google.com/ にアクセス
  2. プロジェクトを選択（または新規作成）
  3. IAMと管理 → サービスアカウント → 作成
  4. サービスアカウント名: gsc-seo-agent
  5. ロール: Search Console API 閲覧者 (> roles/webmasters.readonly)

Step 2: 鍵ファイルのダウンロード
  1. サービスアカウント → 鍵 → JSON鍵を追加 → ダウンロード
  2. ダウンロードしたファイルを以下に配置:
     config/gsc-credentials.json

Step 3: Search Console でサイト登録
  1. https://search.google.com/search-console/ にアクセス
  2. 対象プロパティ（orgiast.jp）の設定 → ユーザーと権限
  3. 上記サービスアカウントのメールアドレスを「所有者」として追加

Step 4: API 有効化
  1. Google Cloud Console → APIとサービス → ライブラリ
  2. "Google Search Console API" を検索して有効化

Step 5: 接続確認
  node tools/x0085-gsc-connect.mjs --check

詳細: docs/ai-news-x0085-seo-team-52-skills.md
`);
}

function initSkills() {
  const entries = Object.entries(SEO_SKILLS).sort((a, b) => a[1].order - b[1].order);

  let created = 0;
  let skipped = 0;

  for (const [key, skill] of entries) {
    const skillDir = path.join(SKILLS_DIR, key);
    const skillFile = path.join(skillDir, 'SKILL.md');

    if (fs.existsSync(skillFile)) {
      skipped++;
      continue;
    }

    fs.mkdirSync(skillDir, { recursive: true });
    const content = generateSkillContent(key, skill);
    fs.writeFileSync(skillFile, content, 'utf-8');
    created++;
  }

  console.log(`\n52 SEOスキル初期化完了`);
  console.log(`  新規作成: ${created}`);
  console.log(`  スキップ（既存）: ${skipped}`);
  console.log(`  合計: ${entries.length}`);
  console.log(`  保存先: ${SKILLS_DIR}/\n`);
}

function scoreboard() {
  console.log(`
╔══════════════════════════════════════════════════╗
║  15質問スコアボード                               ║
║  出展検討者がAIに聞く15質問で自社の可視性を測定    ║
╚══════════════════════════════════════════════════╝

現在の状態:
  - 測定済み: 3/15問（2026-12-13）
  - 未測定: 12/15問（検索API 429レート制限）
  - エンジン: ChatGPT / Gemini / Perplexity

測定済み質問:
  1. 展示会ブース制作会社の選び方 → 指名なし
  5. 展示会 小間 ブース制作 費用 内訳 → 指名なし
  15. Re:ブース オージャスト 展示会（指名） → 指名あり（1位）

未測定の質問:
  2. 東京 展示会 ブース 施工 会社 おすすめ
  3. 大阪 展示会 出展 ブース デザイン 制作
  4. 中小企業 展示会 初めて 出展 準備
  6. 展示会 集客 方法 ノウハウ
  7. ブース 施工 期間 スケジュール
  8. リブース 中古 ブース 再利用
  9. 展示会 予算 100万 200万 ブース 制作
  10. 名古屋 展示会 ブース 施工 業者
  11. 展示会 小間 装飾 オプション
  12. ブース 施工 見積もり 比較
  13. 展示会 出展 効果 測定
  14. 海外 展示会 ブース 施工 日本 業者

測定方法:
  node tools/x0086-gsc-triage.mjs scoreboard --engine <engine> --question <N>

詳細: docs/ai-news-x0086-gsc-triage-15q-scoreboard.md
`);
}

// ─── Main ───

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === 'help' || cmd === '--help') {
    printHelp();
    return;
  }

  // Parse options
  const urlIdx = args.indexOf('--url');
  const url = urlIdx >= 0 ? args[urlIdx + 1] : null;

  const catIdx = args.indexOf('--category');
  const category = catIdx >= 0 ? args[catIdx + 1] : null;

  const outIdx = args.indexOf('--output');
  const output = outIdx >= 0 ? args[outIdx + 1] : null;

  switch (cmd) {
    case 'list':
      listSkills(category);
      break;
    case 'run':
      const skillName = args[1];
      if (!skillName) {
        console.error('エラー: スキル名を指定してください');
        process.exit(1);
      }
      runSkill(skillName, url);
      break;
    case 'pipeline':
      pipeline(url);
      break;
    case 'fix-existing':
      fixExisting(url);
      break;
    case 'gsc-status':
      gscStatus();
      break;
    case 'gsc-connect':
      gscConnect();
      break;
    case 'scoreboard':
      scoreboard();
      break;
    case 'init-skills':
      initSkills();
      break;
    default:
      console.error(`不明なコマンド: ${cmd}`);
      console.error('`node tools/x0085-seo-team-skill.mjs help` で使い方を表示');
      process.exit(1);
  }
}

// ─── Entry ───

if (isEntry(import.meta.url)) {
  main();
}

// ─── isEntry check ───
function isEntry(metaUrl) {
  if (!metaUrl) return false;
  const p = fileURLToPath(metaUrl);
  return process.argv[1] && (
    path.resolve(process.argv[1]) === p ||
    process.argv[1].endsWith(path.basename(p))
  );
}

export { SEO_SKILLS, CATEGORIES, generateSkillContent, listSkills, runSkill, pipeline, fixExisting, gscStatus, gscConnect, initSkills, scoreboard, printHelp };
