# X-0085: Claude CodeをSEOチーム化する52スキル

> 2026-12-13 実装。自動セッションによる。
> 関連: [X-0086: GSCトリアージ・15質問スコアボード](../docs/ai-news-x0086-gsc-triage-15q-scoreboard.md) ／ [X-0107: GSC×Claude Code SEO自動化](./ai-news-x0107-gsc-claude-code-seo-loop.md) ／ [X-0125: 金曜1ファイルSEOプレイブック](./ai-news-x0125-seo-playbook.md)

---

## 1. 概要

Claude Code を SEO チームとして機能させるため、52の無料SEOスキルを実装した。スキルは7カテゴリに分類され、既存ページ修正（Step 5）を新規記事作成より優先する設計。

**参照元**: Zenn 投稿「Claude CodeをSEOチーム化する52スキル」— サイト・GSC・ライブ検索データを接続し、52の無料SEOスキルを入れ、既存ページ修正を先に実行する手法。Voicyの事例では16ヶ月で245Kクリック増。

## 2. アーキテクチャ

```
tools/x0085-seo-team-skill.mjs  ← オーケストレーター（52スキル統合管理）
  ├── list                   全スキル一覧
  ├── run <skill>            単一スキル実行
  ├── pipeline              全スキルパイプライン
  ├── fix-existing           Step5: 既存修正優先
  ├── gsc-status             GSC接続状態
  ├── gsc-connect            GSC接続セットアップ
  ├── scoreboard             15質問スコアボード
  └── init-skills            SKILL.md生成

tools/x0085-gsc-connect.mjs  ← GSC接続ツール
  ├── --check                接続状態チェック
  ├── --sites                サイト一覧
  └── --fetch                データ取得

skills/<52-skill-dirs>/SKILL.md  ← 各スキルの定義
```

## 3. 52スキル一覧

### コンテンツ・オンページSEO（15スキル）
| # | スキル | 説明 |
|---|--------|------|
| 1 | title-meta-optimizer | タイトル・メタディスクリプション最適化 |
| 2 | heading-structure | 見出し構造（H1-H6）監査 |
| 3 | content-readability | コンテンツ可読性改善 |
| 4 | keyword-usage | キーワード使用分析 |
| 5 | internal-linking | 内部リンク最適化 |
| 6 | external-linking | 外部リンク品質チェック |
| 7 | image-alt-text | 画像altテキスト監査 |
| 8 | content-freshness | コンテンツ鮮度チェック |
| 9 | canonical-url | 正規URL設定検証 |
| 10 | hreflang-tags | hreflangタグ実装 |
| 11 | faq-schema | FAQ構造化データ |
| 12 | breadcrumb-schema | パンくずリスト構造化データ |
| 13 | article-schema | 記事・ニュース構造化データ |
| 14 | local-business-schema | ローカルビジネス構造化データ |
| 15 | event-schema | イベント構造化データ |

### テクニカルSEO（10スキル）
| # | スキル | 説明 |
|---|--------|------|
| 16 | robots-txt | robots.txt最適化 |
| 17 | sitemap-xml | XMLサイトマップ生成・検証 |
| 18 | page-speed | ページ速度改善（Core Web Vitals） |
| 19 | mobile-friendly | モバイルフレンドリーチェック |
| 20 | https-ssl | HTTPS/SSL検証 |
| 21 | redirect-chain | リダイレクトチェーン検出 |
| 22 | broken-links | リンク切れ検出 |
| 23 | duplicate-content | 重複コンテンツ検出 |
| 24 | pagination | ページネーションSEO |
| 25 | crawl-budget | クロール予算最適化 |

### コンテンツ戦略（8スキル）
| # | スキル | 説明 |
|---|--------|------|
| 26 | keyword-research | キーワードリサーチ |
| 27 | content-gap | コンテンツギャップ分析 |
| 28 | topic-cluster | トピッククラスター戦略 |
| 29 | content-brief | コンテンツブリーフ作成 |
| 30 | competitor-analysis | SEO競合分析 |
| 31 | serp-analysis | SERP特徴分析 |
| 32 | search-intent | 検索意図分類 |
| 33 | content-calendar | コンテンツカレンダー作成 |

### ローカルSEO（5スキル）
| # | スキル | 説明 |
|---|--------|------|
| 34 | google-business-profile | Googleビジネスプロフィール最適化 |
| 35 | local-keywords | ローカルキーワード最適化 |
| 36 | local-landing-page | ローカルランディングページ最適化 |
| 37 | review-management | レビュー管理・返信 |
| 38 | local-citations | ローカル引用（NAP）統一 |

### リンク構築・権威（5スキル）
| # | スキル | 説明 |
|---|--------|------|
| 39 | backlink-audit | 被リンクプロファイル監査 |
| 40 | internal-link-structure | サイト全体内部リンク構造分析 |
| 41 | broken-link-building | リンク切れビルディング機会 |
| 42 | resource-page-link | リソースページリンク獲得 |
| 43 | authority-content | 権威コンテンツ（スカイスクレイパー） |

### 測定・分析（5スキル）
| # | スキル | 説明 |
|---|--------|------|
| 44 | gsc-analysis | Google Search Console分析 |
| 45 | ga4-seo | GA4×SEO統合分析 |
| 46 | rank-tracking | キーワード順位追跡 |
| 47 | seo-reporting | SEOレポーティング |
| 48 | conversion-seo | SEOコンバージョン追跡 |

### AI/LLMO最適化（4スキル）
| # | スキル | 説明 |
|---|--------|------|
| 49 | ai-overview-optimization | AI Overview引用最適化 |
| 50 | llm-discoverability | LLM/チャットボット発見性 |
| 51 | structured-data-llm | LLM向け構造化データ |
| 52 | voice-search | 音声検索最適化 |

## 4. Step5: 既存ページ修正優先フロー

新規記事作成より既存ページ修正を優先する実行順序:

```
Phase A: 診断
  1. gsc-analysis        ← GSCデータで現状把握
  2. page-speed          ← Core Web Vitals確認
  3. content-gap         ← コンテンツ不足の特定
  4. duplicate-content   ← 重複チェック

Phase B: 技術修正（自動化しやすい）
  5. title-meta-optimizer ← タイトル・メタ改善
  6. heading-structure    ← 見出し構造修正
  7. canonical-url        ← 正規URL設定
  8. broken-links         ← リンク切れ修正
  9. redirect-chain       ← リダイレクト最適化
  10. robots-txt          ← robots.txt最適化

Phase C: コンテンツ改善（判断が必要な場合あり）
  11. internal-linking    ← 内部リンク追加
  12. image-alt-text      ← altテキスト改善
  13. content-readability ← 可読性改善
  14. content-freshness   ← 鮮度更新

Phase D: 構造化データ
  15. faq-schema          ← FAQスキーマ
  16. breadcrumb-schema   ← パンくずスキーマ
  17. event-schema        ← イベントスキーマ

Phase E: 効果測定（2週間後）
  18. gsc-analysis        ← 改善効果確認
```

## 5. GSC接続状態

**現在のブロッカー**: GSCサービスアカウント鍵（`sheets-sa.json`）不在。

必要な手順:
1. Google Cloud Console でサービスアカウント作成
2. Search Console API 有効化
3. JSON鍵を `config/gsc-credentials.json` に配置
4. Search Console でサイト所有者権限を追加
5. `node tools/x0085-gsc-connect.mjs --check` で接続確認

鍵配置後は以下が可能になる:
- `node tools/x0085-seo-team-skill.mjs gsc-status` で接続確認
- `node tools/x0085-gsc-connect.mjs --fetch` で90日分のデータ取得
- GSCデータを起点にしたSEO改善ループ（X-0107連携）

## 6. オージャストでの適用手順

### フェーズ1: 基盤整備
```bash
# GSC接続
node tools/x0085-gsc-connect.mjs --check
node tools/x0085-gsc-connect.mjs --sites
node tools/x0085-gsc-connect.mjs --fetch --site "https://orgiast.jp/"

# 既存ページのSEO診断
node tools/x0085-seo-team-skill.mjs pipeline --url https://orgiast.jp/booth/
```

### フェーズ2: ブース施工事例ページの改善
```bash
# 既存修正優先モード
node tools/x0085-seo-team-skill.mjs fix-existing --url https://orgiast.jp/booth/case/

# 15質問スコアボードでAI可視性測定
node tools/x0085-seo-team-skill.mjs scoreboard
```

### フェーズ3: 週次PDCA
- 金曜朝に `seo/seo-playbook.md` を更新
- GSCデータで先週施策を採点
- 最大3件の新規施策を定義
- 直近14日未編集ページのみ対象

## 7. 既存ツールとの連携

| 既存ツール | X-0085との関係 |
|-----------|---------------|
| `seo/ahrefs-gsc-priority.mjs` | スキル#44（gsc-analysis）から呼び出し |
| `seo/ga4-ai-pipeline.mjs` | スキル#45（ga4-seo）の基盤 |
| `seo/x0055-csv-content-factory.mjs` | スキル#27（content-gap）・#29（content-brief）の実装 |
| `seo/x0054-local-seo-workflow.mjs` | スキル#34-38（ローカルSEO群）の基盤 |
| `seo/x0065-tech-seo-crawler.py` | スキル#16-25（テクニカルSEO群）の基盤 |
| `tools/x0086-gsc-triage.mjs` | スキル#44（gsc-analysis）の一部 |
| `ai-visibility/x0086/` | スキル#49（ai-overview-optimization）の測定データ |
| `seo/seo-playbook.md` | 週次PDCAの運用ファイル |
| `research/ai-news-x0125-seo-playbook.md` | 週次PDCAの設計 |

## 8. 残課題

1. **GSC鍵の取得・配置**（最大ブロッカー）: kim@orgiast.jp で Google Cloud Console からサービスアカウント鍵を取得し `config/gsc-credentials.json` に配置
2. **各スキルの実行ロジック実装**: 現在はスキル定義（SKILL.md）のみ。実際の分析・改善ロジックは各スキルごとに別途実装が必要
3. **15質問スコアボード残12問**: 検索API 429レート制限解除後に測定
4. **実サイトへの適用**: ブース施工事例ページのメタ・内部リンク修正を実際に実施
5. **週次PDCAの定期実行**: 金曜朝の自動実行設定
