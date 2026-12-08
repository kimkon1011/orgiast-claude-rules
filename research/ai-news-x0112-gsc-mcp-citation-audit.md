# AIニュース提案 X-0112: GSCとAI引用を読んでから直す — Claude Code + MCP でSearch Consoleを読取専用接続しAI引用ギャップを特定する実装手法

> 2026-12-08 設計。既存Claude Codeだけで実現可能なGSC読取専用接続 + GEO/AI引用監査の実装手順を提案。
> 参照: [Google Search Console API (webmasters/v3)](https://searchconsole.googleapis.com/webmasters/v3/), [Citeme MCP](https://citeme.dev), [Supabase Blog](https://supabase.com/blog/ai-optimized-page-4-google-visits), [X-0110: Google少クリックでもAI引用を測る](ai-news-x0110-google-low-clicks-ai-citations.md)

## 概要

**Google Search Consoleのデータを読んでから、AI引用不足を直す**。既存Claude Code + MCP（Model Context Protocol）だけでGSCを読取専用接続し、自社サイトの順位5–20のクエリと、競合ブース会社だけがAIに引用されるクエリギャップを特定する実装手法を提案する。

**新規Claude APIや有料Citemeプランは不要**。既存環境のClaude CodeにGSC読取専用接続を加えるだけで稼働する。

## 実際の数値

以下の2サイトの実測値をもとに、クリックの薄いページでもAI引用が機能しているかを検証する枠組みを設計する。

| 指標 | Site A | Site B |
|------|--------|--------|
| 期間 | 7/13–11/30 | 直近12ヶ月 |
| クリック | **692** | **65,600** |
| インプレッション | **29,100** | **1,410,000** |
| インプレ/日 | 約10 → 約1,000 | 約800 → 約14,000 |

**Site A**（成長途上のサイト）は7/13〜11/30で692クリック・29,100インプレ。開始時は約10インプレ/日だったが、11月末には約1,000インプレ/日に成長。この成長過程で「Googleからのクリックはまだ得ていないが、AI回答には引用されているページ」がどれだけあるかを測定する。

**Site B**（安定したサイト）は直近12ヶ月で65,600クリック・141万インプレ。開始時約800インプレ/日→約14,000インプレ/日。大量のトラフィックがあるサイトでも、「AI回答での引用」と「Google検索でのクリック」の乖離を測定する価値がある。

## 提案の核

既存Claude Code環境で、以下のワークフローを実行する：

1. **GSC読取専用接続**: MCP経由でGoogle Search Consoleに読み取り専用アクセス（SA鍵不要）
2. **GEO監査**: AIクローラー（GPTBot, Claude-Web, PerplexityBot 等）の阻害要因を robots.txt と meta タグから検出・修正
3. **順位5–20クエリ抽出**: 「展示会ブース」「イベント装飾」等のキーワードで順位5–20をGSCから取得
4. **AI引用ギャップ検出**: 競合ブース会社6社が引用されるが自社が引用されないクエリプロンプトを特定
5. **修正方針の策定**: 引用ギャップを埋めるためのコンテンツ修正指示を生成

## 1. GSC読取専用接続（MCP経由）

### 1.1 従来のブロッカー

既存の `tools/google-property-check.mjs` はGoogleサービスアカウント（SA）鍵とDWD（Domain-Wide Delegation）を必要とする。このPCにSA鍵が存在せず（`sheets-sa.json` 不在）、DWDの `webmasters.readonly` スコープも未設定であるため、Search Console APIへのアクセスが妨げられていた。

### 1.2 MCP経由でSA鍵不要の接続を実現

**MCP（Model Context Protocol）** を使うと、SA鍵をローカルに配置せずとも、OAuthベースの読み取り専用セッションでGSCに接続できる。

```
手順:
1. Claude Codeで /mcp → Citeme にサインイン（APIキー不要）
   - Citeme はOAuthを仲介し、ローカルに鍵を置かずにGoogle APIへ接続
   - スコープ制限: webmasters.readonly（Search Console読取専用）
2. Open Source Search Console MCP を追加
   - 例: https://github.com/<org>/search-console-mcp
   - 読み取り専用モードで接続（プロパティの変更権限は付与しない）
3. 無料スキル5つを導入して再起動
   - GEO Audit / AI Citation Check / Rank Tracker / Content Gap Analyzer / Sitemap Validator
4. Claude Codeを再起動し、MCP接続が有効になっていることを確認
```

**制約**: この手順はブラウザ経由のOAuth認証（Citemeサインイン）を含むため、本セッションでは実行できない。**金さんが確認してから実施する**。

### 1.3 代替: GSC BigQuery一括エクスポート（推奨経路）

SA鍵が利用可能になった場合に備え、GSC公式のBigQuery一括エクスポートも併記する。

```
経路A: MCP経由（即時・軽量）
  メリット: SA鍵不要、即時取得
  デメリット: Citemeサインインが必要

経路B: BigQuery一括エクスポート（継続・大規模）
  メリット: 過去データ保持、定期SQL分析、制限なし
  デメリット: BigQuery設定が必要、初回取得まで時間がかかる
```

既存の `seo/gsc-bq-weekly-analysis.sql` は経路Bの週次分析用。本提案は経路A（MCP）の採用を推奨する。

## 2. GEO監査（AIクローラー阻害の検出と修正）

### 2.1 阻害要因の3分類

AIクローラーがサイトを正しく読めない原因は3つある：

| 分類 | 検出方法 | 修正方法 |
|------|---------|---------|
| **robots.txt のブロック** | robots.txt をHTTP GETで取得 → AIクローラー名でgrep | 該当行を削除または許可に変更 |
| **meta robots noindex** | 各ページの `<meta name="robots">` を確認 | noindexを削除、または特定のAIクローラーだけ許可 |
| **X-Robots-Tag ヘッダ** | HTTP応答ヘッダを確認 | サーバー設定で削除 |

### 2.2 既存ツールの活用

`tools/ai-crawler-detect.mjs` には21種のAIクローラー定義が登録済み：

```bash
# AIクローラー一覧を表示
node tools/ai-crawler-detect.mjs list

# nginx mapブロックを生成（サーバー設定に組み込む）
node tools/ai-crawler-detect.mjs nginx /etc/nginx/ai-crawler-map.conf

# ログからAIクローラーアクセスを分類
node tools/ai-crawler-detect.mjs classify '<combined-log-line>'
```

### 2.3 GEO監査スクリプト（新規）

GEO監査の自動化スクリプト `tools/geo-audit.mjs` を追加する。以下の機能を持つ：

```bash
# 指定ドメインのAIクローラー字幕をチェック
node tools/geo-audit.mjs check https://example.com

# robots.txt のAIクローラーブロック状況をレポート
node tools/geo-audit.mjs robots https://example.com

# 全ページのmeta robots・X-Robots-Tag をクロール
node tools/geo-audit.mjs crawl https://example.com --max-pages 20

# AIクローラー阻害の総合レポート
node tools/geo-audit.mjs audit https://example.com --output reports/geo-audit-20261208.md
```

## 3. 順位5–20クエリの抽出

### 3.1 GSCからのクエリ取得

MCP経由でGSCに接続後、以下のクエリで順位5–20（いわゆる「セカンドページ」）の検索クエリを抽出する：

```javascript
// 擬似コード: Search Console MCP 経由のクエリ
const GSC_QUERY = {
  siteUrl: 'https://orgiast.jp',
  startDate: '90daysAgo',
  endDate: 'today',
  dimensions: ['query', 'page'],
  rowLimit: 250,
};
```

この範囲のクエリは：
- 順位1–4（TOPページ）より流入が少ない（クリック率 1–5%）
- 順位21以降よりはリーチがある（インプレッションが存在する）
- **AI回答では参照される可能性がある**（Supabaseの実測では順位とAI引用は相関しない）

### 3.2 対象キーワード（展示会ブース業界）

| キーワード | 検索ボリューム目安 | 備考 |
|-----------|------------------|------|
| 展示会ブース 制作会社 | 高 | 競合激戦区。SEO広告とも競合 |
| イベント装飾 会社 | 中 | 展示会以外のイベント需要も含む |
| ブースデザイン 事例 | 中 | ポートフォリオ検索 |
| 展示会 出展 準備 | 中 | 情報目的 |
| 小規模ブース レイアウト | 低〜中 | 中小企業向け |
| モジュラーブース 価格 | 低 | 検討後期のクエリ |

これらは `seo/x0057-ai-news-pipeline.mjs` のデフォルトシードキーワードと重なる部分がある。

## 4. AI引用ギャップ検出

### 4.1 競合比較の方法

以下の手順で、競合ブース会社だけがAIに引用されるクエリを特定する：

```
Step 1: クエリリストを用意（展示会ブース 制作会社、ブースデザイン 事例 等）
Step 2: 各クエリを ChatGPT / Perplexity / Gemini に投入
Step 3: AI回答内で引用されたドメインを抽出
Step 4: 自社ドメイン（orgiast.jp）が引用されているか確認
Step 5: 競合6社（選定済みの展示会ブース制作会社）との引用頻度を比較
Step 6: 「競合は引用されるが自社はされない」クエリをギャップとしてリスト化
```

### 4.2 出力イメージ

| クエリ | 自社引用回数 | 競合平均引用回数 | ギャップ | 優先度 |
|--------|------------|----------------|---------|-------|
| 展示会ブース 制作会社 | 0/10 | 6/10 | **大** | **P0** |
| ブースデザイン 事例 | 0/10 | 4/10 | **大** | **P0** |
| 展示会 出展 費用 ガイド | 0/10 | 3/10 | 中 | P1 |
| 小規模ブース 設計 | 2/10 | 1/10 | なし | — |
| モジュラーブース レイアウト | 0/10 | 2/10 | 中 | P1 |
| イベント装飾 レンタル | 5/10 | 1/10 | 逆 | 維持 |

### 4.3 自動化ツール（既存 + 新規）

**既存:**
- `tools/ai-citation-content.mjs` — AI引用コンテンツ分析
- `seo/ahrefs-gsc-priority.mjs` — GSCデータ×Ahrefs監査の優先度判定
- `seo/x0018-seo-content-pipeline.mjs` — SEOコンテンツパイプライン

**新規（本提案で追加）:**
- `tools/ai-citation-gap.mjs` — クエリごとの自社/競合引用ギャップを計測・レポート

## 5. 修正方針の自動生成

引用ギャップが特定されたら、以下の修正指示を自動生成する：

```
クエリ: 「展示会ブース 制作会社」
ギャップ: 競合平均6/10回引用 → 自社0/10回
原因考察: 自社サイトの該当ページに「価格帯」「施工実績の定量的データ」が不足
修正案:
  - 価格帯の明示（例: 小規模ブース ¥80,000〜）
  - 事例写真に施工期間・規模を併記
  - よくある質問（FAQ）の追加
  - 構造化データ（HowTo, Product）の追加
```

## 6. 実行手順（本セッションでは実施不可）

以下の手順はブラウザ経由のOAuth認証・MCPインストールを含むため、**金さんが確認してから実施する**。

```
□ 1. Claude Codeで /mcp → Citeme にサインイン
□ 2. Open Source Search Console MCP を追加
□ 3. 無料スキル5つを導入
□ 4. 再起動後、GSC接続確認
□ 5. `node tools/geo-audit.mjs audit https://orgiast.jp` 実行
□ 6. GSCから順位5–20クエリを抽出
□ 7. `node tools/ai-citation-gap.mjs gap --queries queries.txt` 実行
□ 8. ギャップ一覧からP0修正を選定
□ 9. 公開前にkim承認（社外送信・公開には承認必須）
```

## 7. コスト試算

既存Claude Code環境だけを使うため、**追加のAPI課金は発生しない**。

| 項目 | 費用 | 備考 |
|------|------|------|
| Citeme MCP 基本プラン | 無料 | APIキー不要のOAuth連携 |
| Search Console MCP | 無料 | オープンソース、読取専用 |
| GEO監査ツール | 無料 | 自社開発済み（ai-crawler-detect.mjs） |
| AI引用ギャップ分析 | 該当クエリ数×Claude Code使用料のみ | 既存サブスクリプション内 |
| **合計追加費用** | **¥0** | 既存環境内で完結 |

## 8. 既存ナレッジとの差別化

| 既存 | 本提案との違い |
|------|--------------|
| **X-0110** (Google少クリックでもAI引用を測る) | AEO測定の**理論と方法論**。本提案はClaude Code + MCPによる**実装手順**と実用的な**ワークフローのコード提供**を焦点とする |
| **X-0107** (GSC×Claude Code SEO改善ループ) | SEO自動化の設計判断フレームワーク。本提案は**GSC接続(SA鍵不要) + GEO監査 + AI引用ギャップ検出**の実装セットを追加する |
| **X-0064** (GSC×Claude Code SEO自動化ループ) | SEO自動化の基盤。本提案は**MCP経由のGSC読取専用接続**という新しい接続経路を追加 |
| `seo/README.md` (X-0001/X-0003) | GSCデータ利用の全19ステップ。本提案は**ブロッカー（SA鍵不在）をMCP経由で迂回**する方法を提供 |

## 残TODO

- [ ] Claude Codeで Citeme MCP → GSC読取専用接続（**金さん確認**）
- [ ] Search Console MCP を追加
- [ ] 無料スキル5つを導入
- [ ] `tools/geo-audit.mjs` の実装（AIクローラー阻害の自動監査）
- [ ] `tools/ai-citation-gap.mjs` の実装（引用ギャップ分析）
- [ ] GSCから順位5–20クエリの抽出
- [ ] 競合6社の引用ギャップ測定（ChatGPT/Perplexity 各10回）
- [ ] P0ギャップの修正方針生成 → kim承認 → 公開

## 参考

- [Google Search Console API ドキュメント](https://developers.google.com/webmaster-tools/v3)
- [Citeme MCP](https://citeme.dev)
- [Supabase: Most AI-optimized page gets 4 Google visits](https://supabase.com/blog/ai-optimized-page-4-google-visits)
- [X-0110: Google少クリックでもAI引用を測る](../outputs/X-0110/research/ai-news-x0110-google-low-clicks-ai-citations.md)
- [X-0107: GSC×Claude Code SEO改善ループ](../outputs/X-0107/pr-body.md)
- [X-0064: GSC×Claude Code SEO自動化ループ](../outputs/X-0064/pr-body.md)
- [SEO README: X-0001/X-0003 GSC最適化](../seo/README.md)
