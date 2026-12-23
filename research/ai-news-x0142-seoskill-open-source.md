# AIニュース提案 [X-0142]: AI検索最適化オープンソーススキル — 7つのツールでAIOを実践する

**AI Search Optimization (AEO/GEO) を、Data for SEO、cloro、CMS API、Google Search Console、Google Analytics 4、オープンソース可視性トラッカー、クローラーログ解析ツールの組み合わせで実装する包括的スキルセット。プロンプト研究・時系列追跡・競合分析・引用分析・感情分析・インプレッションシェア変化追跡・AI紹介トラフィック確認・修正点提示・クローラーログ追跡を1つのパイプラインに統合する。**

作成: 2026-12-20 Auto Session

---

## 目次
1. [背景：AI検索最適化（AIO）の現在地](#1-背景ai検索最適化aioの現在地)
2. [スキル構成：7つのツールがカバーする領域](#2-スキル構成7つのツールがカバーする領域)
3. [ツール1: cloro + geo-tracker（AI可視性測定）](#3-ツール1-cloro--geo-trackerai可視性測定)
4. [ツール2: Data for SEO（従来SEO＋AI Overviewsデータ）](#4-ツール2-data-for-seo従来seoai-overviewsデータ)
5. [ツール3: Elmo（ダッシュボード＋REST API＋MCPサーバー）](#5-ツール3-elmoダッシュボードrest-apimcpサーバー)
6. [ツール4: LLM Visibility Framework（プロンプト研究）](#6-ツール4-llm-visibility-frameworkプロンプト研究)
7. [ツール5: GEO/AEO Tracker（競合分析・引用分析）](#7-ツール5-geoaeo-tracker競合分析引用分析)
8. [ツール6: Google Search Console + GA4（インプレッション＋AI紹介トラフィック）](#8-ツール6-google-search-console--ga4インプレッションai紹介トラフィック)
9. [ツール7: aeo-crawl-radar / GEO-AI（クローラーログ追跡）](#9-ツール7-aeo-crawl-radar--geo-aiクローラーログ追跡)
10. [オージャスト適用：展示会ブース制作サイト × Grok bot](#10-オージャスト適用展示会ブース制作サイト--grok-bot)
11. [実装ロードマップ](#11-実装ロードマップ)

---

## 1. 背景：AI検索最適化（AIO）の現在地

2026年現在、ChatGPT・Gemini・Perplexity・Grok・Claude・Copilot による**AIアシスタント経由のトラフィック**が従来SEOに取って代わり始めている。SEOの常識（キーワード×被リンク）は通用せず、**LLMが回答ソースとして選択するための最適化（AEO/GEO）**が新たな標準になりつつある。

**市場の変化**:
- ChatGPTが全AI参照トラフィックの83%を占める（SEOcrawl AI 2026）
- Google AI Overviews + AI Mode が検索結果の約15%をカバー
- Grok（xAI）がリアルタイム情報ソースとして台頭
- 「プロンプト」が従来の「キーワード」に代わる測定単位となる

**このスキルが必要な理由**: AI検索最適化は単一のツールで完結しない。プロンプト研究→可視性測定→競合分析→クローラーログ確認→修正→再計測のサイクルを、複数のオープンソースツールとAPIで構築する必要がある。

---

## 2. スキル構成：7つのツールがカバーする領域

| # | ツール | ライセンス | 主機能 | カバー領域 |
|---|--------|-----------|--------|-----------|
| 1 | cloro + geo-tracker | MIT | AI回答API、可視性トラッキング | 全AIアシスタントでの自社/競合出現率 |
| 2 | Data for SEO | 商用API | SERP、AI Overviewsデータ | 従来SEO指標＋Google AI Overviews |
| 3 | Elmo | MIT | ダッシュボード、REST API、MCP | 時系列追跡、多モデル対応 |
| 4 | LLM Visibility Framework | MIT | プロンプト研究、測定パイプライン | プロンプト設計、カテゴリマッピング |
| 5 | GEO/AEO Tracker | MIT | 競合分析、引用ギャップ、SRO | 競合バトルカード、サイト診断 |
| 6 | GSC + GA4 | 無料 | インプレッション、AI紹介トラフィック | 実トラフィックとの相関検証 |
| 7 | aeo-crawl-radar / GEO-AI | MIT | クローラーログ解析、llms.txt生成 | クローラー行動分析、AI readyness |

---

## 3. ツール1: cloro + geo-tracker（AI可視性測定）

**cloro**（cloro.dev）は、ChatGPT・Gemini・Perplexity・Copilot・Grok・AI Overviews・AI Mode・Google Search の8面でブランドやキーワードの出現を追跡するAPI。無料枠500クレジット/月、有料$30/月〜。

**geo-tracker**（github.com/cloro/geo-tracker）はcloro APIをラップするオープンソースの可視性トラッカー。MITライセンス。

**使い方**:
```bash
# cloro APIキーを環境変数に設定
export CLORO_API_KEY="..."

# プロンプトを送信してAI回答を取得
curl -X POST https://api.cloro.dev/v1/ask \
  -H "Authorization: Bearer $CLORO_API_KEY" \
  -d '{"query":"展示会ブース制作 会社 おすすめ","engines":["chatgpt","grok","gemini","perplexity"]}'

# geo-trackerで定期スキャンを設定
geo-tracker scan \
  --prompts prompts.csv \
  --engines chatgpt,grok,gemini,perplexity,copilot \
  --output ./reports/
```

**オージャスト適用**: 「展示会ブース制作」「イベント会場設営」「短納期ブース製作」などのイベント関連プロンプトを定期スキャンし、自社（orgiast.jp）の出現率と競合の出現率を時系列で追跡する。

---

## 4. ツール2: Data for SEO（従来SEO＋AI Overviewsデータ）

Data for SEO（dataforseo.com）は従来のSERP APIに加え、**AI Overviews**や**AI Mode**のデータを提供する商用API。GoogleのAI生成回答部分を構造化データとして取得できる。

**主なエンドポイント**:
- SERP API（通常のGoogle検索結果）
- AI Overviews API（Google検索上のAI概要）
- ドメイン分析 / 競合分析
- ランキング追跡

**オージャスト適用**: 展示会ブース関連キーワードでのGoogleランキング推移と、Google AI Overviewsへの掲載状況を週次でチェック。従来SEOとAIOの両面をカバー。

---

## 5. ツール3: Elmo（ダッシュボード＋REST API＋MCPサーバー）

**Elmo**（github.com/elmo-project/elmo）はMITライセンスのAI可視性トラッカー（489 stars）。特筆すべきは**MCPサーバー**を内蔵している点で、Claude CodeなどのAIエージェントから直接Elmoに問い合わせ可能。

**機能**:
- REST API: プログラムからプロンプトスキャン・結果取得
- MCPサーバー: Claude等のAIエージェントから自然言語でElmoを操作
- ダッシュボード: 可視性スコアの時系列グラフ
- マルチモデル対応: ChatGPT, Gemini, Perplexity, Claude, Grok

**MCP連携例（Claude Codeから）**:
```
# Claude CodeのMCP設定に追加
# ~/.claude/mcp.json
{
  "mcpServers": {
    "elmo": {
      "command": "npx",
      "args": ["-y", "elmo-mcp"],
      "env": {
        "CLORO_API_KEY": "${CLORO_API_KEY}",
        "ELMO_DATA_DIR": "./elmo-data"
      }
    }
  }
}
```

**オージャスト適用**: MCPサーバー経由でClaude Codeから直接「今週の展示会ブース関連プロンプトでの可視性スコアを教えて」と問い合わせ、結果をSlackや週報に自動反映する。

---

## 6. ツール4: LLM Visibility Framework（プロンプト研究）

**AntonioBlago/llm-visibility-framework**（v1.1, 2026年9月）は、LLMがブランドをどうランク付けするかを測定する**完全なプロンプトフレームワーク**。Claude Codeスキルとして実装されている点が特徴。

**5つのNeuro-SEOファネルステージ**:
1. **Problem Aware** — 「◯◯に困っている」プロンプト
2. **Solution Aware** — 「◯◯を解決したい」プロンプト
3. **Product Aware** — 「◯◯できる製品を探している」プロンプト
4. **Brand Aware** — 「おすすめの◯◯会社」プロンプト
5. **Purchase Intent** — 「◯◯会社に見積もり依頼」プロンプト

**Claude Codeスキルとしての呼び出し**:
```
# LLM Visibility Framework スキルをインストール
# /skill install AntonioBlago/llm-visibility-framework

# スキルを実行
/skill llm-visibility "orgiast.jp" "展示会ブース制作" --models claude,gpt-4o,gemini
```

**オージャスト適用**: 展示会ブース制作のNeuro-SEOファネル各段階で50〜100件のプロンプトを設計し、3〜5モデルで定期測定。週次で可視性スコアの変化を追跡する。

---

## 7. ツール5: GEO/AEO Tracker（競合分析・引用分析）

**danishashko/geo-aeo-tracker**（MIT）は最も機能が充実したオープンソースAEOトラッカーの1つ。

**主要機能**:
- **Persona Fan-Out**: ペルソナ別にプロンプトを自動生成（「中小企業の展示会担当者」「イベント企画会社のバイヤー」など）
- **Niche Explorer**: AIが関連の高意図クエリを自動生成
- **Competitor Battlecards**: 自社と競合を横並びで比較（出現数・引用元・センチメント）
- **AEO Audit**: サイトのAI readinessを診断（llms.txt有無、構造化データ、FAQ設計）
- **SRO（Search Result Optimization）Analysis**: マルチステージパイプラインでページ単位の最適化スコアを算出
- **引用ギャップ分析**: 競合が引用されているが自社は引用されていないソースを特定

**CI/CD連携**: GitHub Actionsでcron定期実行し、結果をGitHub Pagesに公開可能。

**オージャスト適用**: 展示会ブース制作カテゴリで競合（乃村工藝社、丹青社、コクヨ、etc.）とのバトルカードを作成。引用ギャップから「どの技術ブログ・事例ページに掲載されればAIに引用されやすくなるか」を特定する。

---

## 8. ツール6: Google Search Console + GA4（インプレッション＋AI紹介トラフィック）

AI検索最適化の効果を測るには、**AIアシスタントからの参照トラフィック**を実測定する必要がある。

**Google Search Console**:
- クエリ単位のインプレッション・クリックを従来通り測定
- **Performance Reports** API（Google APIs Explorer）でプログラム取得
- 週次でインプレッションシェアの変化を追跡

**Google Analytics 4**:
- **AI紹介トラフィックの識別**: referrerにもとづくセグメント
  - `referrer =~ chatgpt\.com|chat\.openai\.com|perplexity\.ai|grok\.com|x\.ai|copilot\.microsoft\.com`
- **Default Channel Grouping の "AI Referral" カスタムチャネル**を作成
- **Acquisition > Traffic acquisition** レポートでAIアシスタントからの流入数を計測

```sql
-- GA4 BigQuery エクスポートを使用する場合
SELECT
  COUNT(DISTINCT session_id) AS ai_sessions,
  SUM(session_revenue) AS ai_revenue
FROM `project.analytics.events_*`
WHERE
  REGEXP_CONTAINS(page_referrer, r'(chatgpt|perplexity|grok|copilot)\.(com|ai)')
  AND _TABLE_SUFFIX BETWEEN '20261201' AND '20261231'
```

**オージャスト適用**: Google Search Console + GA4で「展示会ブース制作」「イベント企画」関連のインプレッション推移とAI紹介トラフィックを週次計測。増減があれば原因をプロンプト可視性データと突き合わせる。

---

## 9. ツール7: aeo-crawl-radar / GEO-AI（クローラーログ追跡）

AIクローラー（GPTBot, ClaudeBot, Google-Extended, GrokBot, PerplexityBot など）が自社サイトをどの程度訪問しているかを**サーバーログから解析**する。

**aeo-crawl-radar**（Python、MIT）:
- nginx/Apache/Cloudflare/Vercel のログをローカル解析
- 25種類のAIクローラーを識別（SHA-256でIP匿名化）
- **サイトマップギャップレポート**: AIクローラーが一度も取得していないページを特定
- DNS逆引きでなりすましBotを検出
- 履歴をローカルSQLiteに保存

**GEO-AI**（TypeScript、MIT）:
- 16種類以上のAIクローラー設定済み（GrokBot含む）
- **llms.txt自動生成**: AIクローラー向けのサイト構造情報を自動生成
- **per-bot allow/disallowルール**生成
- キャッシュ、SEOシグナル、AI description生成

```bash
# aeo-crawl-radar: Vercelログを解析
aeo-crawl-radar parse --source vercel --log-dir ./logs/ --days 30

# 結果: 取得頻度の高いページ・低いページ・Git Botが来ていないページ
aeo-crawl-radar report --gap
```

**オージャスト適用**: Vercel（orgiast.jpのホスティング）のログダウンからAIクローラーの訪問頻度を週次チェック。展示会ブース制作の事例ページがGrokBotに取得されているかを確認する。

---

## 10. オージャスト適用：展示会ブース制作サイト × Grok bot

### 現状の仮説
オージャストの展示会ブース制作サイト（orgiast.jp/booth/）は、Grok（xAI）が「展示会ブース制作 会社 おすすめ」のようなプロンプトでどの程度引用しているかが未測定。

### 適用手順

**Phase 1: ベースライン測定（Week 1）**
1. cloro + geo-tracker で現状の出現率を測定（10〜20のイベント関連プロンプト）
2. LLM Visibility Framework でファネル段階別プロンプトセット（50件）を設計
3. 現状のインプレッション数をGSCから取得（過去3ヶ月）

**Phase 2: クローラー最適化（Week 2）**
1. GEO-AI で llms.txt を生成しサイトに配置
2. aeo-crawl-radar でGrokBotの訪問状況を確認
3. 各ページに構造化データ（FAQ・HowTo・Article）を追加

**Phase 3: コンテンツ最適化（Week 3-4）**
1. GEO/AEO Tracker の引用ギャップ分析で不足ソースを特定
2. 競合バトルカードから自社の弱いプロンプト領域を特定
3. 不足しているプロンプト領域向けのページ・ブログ記事を作成

**Phase 4: 定期監視（Weekly）**
1. Elmo MCPサーバー経由で週次スキャンを自動化
2. GA4のAI紹介トラフィックを週次確認
3. 変化があればSlack通知（または週報に自動反映）

### Grok bot特化のポイント
- Grokは**リアルタイム情報**を重視する傾向 → 展示会の最新実績・ニュースリリースを頻繁に更新
- GrokはX（Twitter）のポストを強く参照 → 展示会参加報告のXポストを増やす
- GrokBotのUser-Agent: `GrokBot/1.0` → aeo-crawl-radar でフィルタリング可能

---

## 11. 実装ロードマップ

| フェーズ | 期間 | やること | ツール |
|---------|------|---------|-------|
| P0: 環境構築 | 3日 | cloro APIキー取得、Elmo MCP設定、GSC+GA4連携 | cloro, Elmo, GSC, GA4 |
| P1: プロンプト設計 | 5日 | Neuro-SEOファネル50件設計、Persona Fan-Out実行 | LLM Visibility Framework, GEO/AEO Tracker |
| P2: ベースライン | 3日 | 全モデルでスキャン実行、GrokBot訪問確認 | geo-tracker, aeo-crawl-radar |
| P3: サイト最適化 | 7日 | llms.txt生成、構造化データ追加、引用ギャップ埋め | GEO-AI, GEO/AEO Tracker |
| P4: 自動化 | 3日 | CI/CD定期実行、MCP連携、Slack通知 | GitHub Actions, Elmo MCP |
| P5: 測定 | 継続 | 週次レポート、改善サイクル | 全ツール |

### コスト試算（月額）
- cloro API: $30〜100/月（無料枠500クレジット→スケール次第）
- Data for SEO: $20〜50/月（従量制）
- GSC/GA4: 無料
- Elmo/GEO-AI/GEO/AEO Tracker: セルフホストで無料（サーバー代別）
- Total: **$50〜150/月**（全てのAI可視性をカバー）

---

## 参考リンク
- [cloro.dev](https://cloro.dev) — AI Answers API
- [geo-tracker (cloro)](https://github.com/cloro/geo-tracker) — MITライセンス可視性トラッカー
- [Elmo](https://github.com/elmo-project/elmo) — MCPサーバー内蔵ダッシュボード
- [LLM Visibility Framework](https://github.com/AntonioBlago/llm-visibility-framework) — Claude Codeスキル
- [GEO/AEO Tracker](https://github.com/danishashko/geo-aeo-tracker) — 競合分析・引用ギャップ
- [GEO-AI](https://github.com/madeburo/GEO-AI) — llms.txt生成・クローラー設定
- [aeo-crawl-radar](https://github.com/waseemnasir2k26/aeo-crawl-radar) — クローラーログ解析
- [GetCito](https://github.com/ai-search-guru/getcito) — 世界初のオープンソースAIOツール
- [Crawlytics-OSS](https://github.com/metawhisp/crawlytics-oss) — クローラー×流入相関