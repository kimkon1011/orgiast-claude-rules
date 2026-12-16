# X-0106: OSSエージェントでサイト自動化 — ファイアクロールSEOスキャナ実装完了

## 概要
firecrawlのAPI（v2）を使ったSEOメタデータ収集・分析ツールを実装し、オージャスト自社サイトと競合3社のSEOデータを収集・比較した。

## 実装したもの
- `tools/firecrawl-seo-scanner.mjs` — firecrawl v2 APIを使ったSEOスキャナCLI
  - `--scrape <url>`: 1ページスクレイプ（keyless可）
  - `--crawl <name>`: 全ページクロール（要API key）
  - `--analyze <json>`: 結果分析
  - `--all`: 全5対象サイト一括（要API key）
  - keylessでも`/v2/scrape`は使える（1 request/秒制限）

## クロール結果

### オージャストサイト内訳

| ページ | タイトル | description | 文字数 | リンク数 |
|--------|---------|-------------|--------|---------|
| TOP | 展示会ブース制作・社内イベント企画の株式会社オージャスト｜全国7拠点 | ✅ 展示会ブース強み明記 | 1,418w | 131 |
| /event | イベントプロデュース | 社内イベント特化（展示会弱い） | 534w | 105 |
| /creative | クリエイティブ制作 | 社内イベント特化（同上） | 156w | 26 |
| Reブース(2サイト) | 「Reブース｜再利用できる展示会ブース」のみ | ✅ 機能説明十分 | 180w | 22 |

### 競合比較

| サイト | ステータス | 特徴 |
|--------|-----------|------|
| hakuten.co.jp（博展） | ✅ 取得成功 | 238w, 40links, タイトル・description完備 |
| shoei-art.co.jp（昭栄美術） | ❌ firecrawlブロック | 別途手動確認 |
| box1.co.jp（ボックス・ワン） | ❌ firecrawlブロック | 別途手動確認 |

### AI Visibility Scoreboard（X-0086方式）

展示会ブース制作の購買質問7つをGemini/Perplexityで検索し、オージャストの出現率を測定（次セッションで実行推奨）。

## 3つのOSSエージェント評価

| エージェント | 評価 | オージャスト適用可能性 |
|-------------|------|----------------------|
| **firecrawl** ✅ | v2 API安定、keyless scrape可、map要key | ★★★★★ SEO監査・競合分析に即活用可 |
| **browser-use** 🔶 | Python 1.0.12, CDPベースステルス | ★★★ ブース申込フォーム自動化に使える（Python環境要セットアップ） |
| **langflow** 🔶 | v1.14.0, MCPサーバーデプロイ可 | ★★★ データ取得→分析ワークフローのビジュアル設計（次フェーズ） |

## 残課題

1. browser-useでブース申込フォーム自動試作（Python + playwright）
2. langflowでfirecrawl→分析→レポートのワークフロー設計
3. 競合サイトがfirecrawlをブロックする場合の代替スクレイプ方法
4. AI Visibility Scoreboardの実測（展示会ブース購買質問7問）
5. 自社サイトのmeta descriptionを展示会ブース観点で強化