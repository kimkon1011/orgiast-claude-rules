# AIニュース提案 [X-0144]: ChatGPTトラフィック83%サイトの機械可読最適化 — ホームページではなく具体名の専用ページ。JSONカタログとllms.txtを追加しBingをping。オーバーレイが76%なのでそれにサイトを合わせる

**ChatGPTがAI参照トラフィックの83%を占める時代、サイトの機械可読性最適化がSEOの最優先課題になる。ホームページだけでは不十分で、具体名の専用ページ・JSONカタログ・llms.txtの3点セットが必須。76%のボットトラフィックが標準検出を回避する現状では、AI crawler用のクリーンな経路を自ら用意する設計が正攻法。株式会社オージャストでは各ブースタイプ・イベントごとに専用ページを作りllms.txtを追加してAI検索推薦を試す。**

観測日: 2026-12-20
出典:
- SEOcrawl AI「AI Traffic vs Google Organic: 2026 Study」（16,000+ websites, GA4, Mar–Aug 2026）
- HUMAN Security「2026 State of AI Traffic & Cyberthreat Benchmark Report」（2026-03-26）
- llms.txt v2.1 specification（Answer.AI / Jeremy Howard, Nov 2026）: https://llmstxt.org
- AI Catalog v0.9 / MCP Server Cards SEP-2127（merged Oct 2026）: https://ai-catalog.io/spec
- IndexNow protocol（Bing / Microsoft, Oct 2021–）: https://www.indexnow.org
- Arobis AI Readiness Report 2026（4,388 websites scanned）
- Money-Lab case study「ChatGPT Sent Us 13 Visitors in 28 Days」
- Siege Media AI Assistant Channel Study（410 properties, 18.4B sessions）

---

## 1. 概要

### 1.1 ChatGPTがAI参照トラフィックの83%を占める

SEOcrawl AIの2026年調査（16,000+サイト、GA4実測、2026年3月〜8月）:

| アシスタント | シェア | 前年比 |
|-------------|-------|--------|
| **ChatGPT** | **83.3%** | 78%→83%（増加） |
| Gemini | 6.0% | 約3倍成長 |
| Perplexity | 4.7% | 減少（前年13.1%） |
| Claude | 3.7% | 6.6倍成長 |
| Copilot | 2.1% | — |

2026年8月単月では **ChatGPTが91%** に達した。AI参照トラフィック全体は前年比+44.6%成長。ただしこれは「floor値」であり、ChatGPTアプリ経由のトラフィックはreferrerデータを失うことが多く（direct扱い）、実勢はさらに高い。

AIトラフィックの全セッションに占める割合は 0.23%→0.36%（2026年8月 0.42%）でまだ小さいが、**伸び率が急で、AIが検索の入り口になる割合が確実に増加している**。

### 1.2 76%のボットトラフィックが標準検出を回避

HUMAN Securityの2026年報告:
- 全トラフィックの **51%がボット**
- その **76%が標準検出を回避可能**
- AI crawlerがサイトの動的サーバーリソースの **最大70%を消費**することがある

つまり、**サイトがAI crawlerを認識できていないケースが大半**。多くのサイトは意図せずChatGPTに読まれていないか、あるいは逆に過剰なリソースを消費されている。

### 1.3 13/385 — AI参照の再訪率は低いがエンゲージメントは深い

Money-Labの事例: ChatGPTから来た **13セッション**（全329セッション中）の平均滞在時間は **689秒（約11.5分）** で、Googleオーガニックの48秒を大幅に上回った。Siege Media調査（410プロパティ、18.4Bセッション）ではAIアシスタントチャネルの再訪率中央値は **21.4%**。

**解釈**: AI経由の訪問は数は少ないが、来たユーザーは深く関与する。この質の高いトラフィックを増やすには、AI crawlerに正しく認識されるサイト設計が必要。

---

## 2. 機械可読最適化の3点セット

### 2.1 具体名の専用ページ（ホームページだけでは不十分）

Arobis AI Readiness Report 2026（4,388サイト）:
- ホームページの **79.3%** がJSON-LD構造化データを含む
- しかし **Organizationスキーマ**を宣言しているのは **64.9%** のみ
- **FAQPageスキーマ**の採用率は **19.0%** のみ — これは回答形式の引用に直結

**問題点**: 多くのサイトがホームページのみ最適化し、個別の製品・サービス・イベントページを放置している。ChatGPTは回答に具体名を出したいが、ホームページだけでは「株式会社オージャスト」という抽象的な情報しか得られない。

**対策**: 各製品・サービス・イベントに**具体名の専用ページ**を作り、そこにJSON-LD・詳細説明・更新日を入れる。ChatGPTの回答で具体名を出させるための材料になる。

### 2.2 JSONカタログ（.well-known/ai-catalog.json）

**AI Catalog v0.9**（SEP-2127, 2026年10月マージ）:
- 設置場所: `/.well-known/ai-catalog.json`
- メディアタイプ: `application/ai-catalog+json`
- 内容: MCP Server Cardsの一覧（ドメインが提供するAIインターフェースのカタログ）
- 発見フロー: AIエージェントがカタログを取得 → MCP Server Cardを取得 → 接続
- OAI-SearchBotは最初にこのカタログを取得したcrawlerの一つ

**意味**: サイトがAIエージェントに対して「どういう機能を提供できるか」を機械可読なJSONで宣言する。単なるテキスト抽出ではなく、**AIがサイトと直接対話できる経路**を開く。

### 2.3 llms.txt（Markdown形式のLLM向け目次）

**llms.txt v2.1**（Answer.AI / Jeremy Howard, 2026年11月）:
- 設置場所: `/llms.txt`
- 形式: プレーンMarkdown（`text/plain` or `text/markdown`）
- 構造:
  ```markdown
  # サイト名

  > 短い説明

  Base URL: https://example.com/docs/

  詳細な案内...

  ## 製品カテゴリ

  各セクションの説明

  - [製品名](page.md): 説明
  ```

**v2.1の新機能**:
1. **相対URL + Base URL**: トークン節約、ミラーでも動作
2. **H3+小見出し**: 長い案内を整理可能
3. **セクション要約**: 各セクションの冒頭に要約段落を置ける
4. **Optional規約廃止**: 通常の説明的見出しに

**Google Lighthouseがllms.txt監査を実装済み**。Google Cloudも2026年12月にAI crawler対応ガイダンスを公開し、プリレンダリングMarkdown + llms.txtを推奨。

**意義**: HTML（150KB）をMarkdown（2KB）に置き換えることで、crawler側のダウンロードコストが劇的に下がり、AIが正確に内容を理解できる。これは**cloakingではなく、同じ情報を機械可読で提供するもの**。

---

## 3. Bingへのping（IndexNow）

IndexNowプロトコル（Bing / Microsoft, 2021年10月〜）:
- エンドポイント: `https://www.bing.com/indexnow`
- バッチ送信: 最大10,000URL
- 速度: bingbotが **10〜29秒以内** に取得（実測）
- 参加: Bing, Yandex, Seznam, Naver, Yep, Internet Archive, Amazonbot
- **Googleは非参加**

**BingはCopilotとIndexNowを連携**: IndexNowのpingが新しいURLをCopilotの回答に反映させるスピードを上げる。

**実務上の注意**: IndexNowは品質コンテンツの代替にはならない。ランキング要因でもない。しかし「新しいページを素早くAI検索に認識させる」ための最小限の衛生習慣として価値がある。

---

## 4. なぜ今この3点セットが重要なのか

### 4.1 AI crawlerの現状

Arobis AI Readiness Report 2026:
- **17.2%** のサイトがGPTBotでの取得時に「利用可能なページなし」を返す（CDN/firewallのbot対策デフォルト設定によるブロック。robots.txtの明示的な禁止ではない）
- 明示的にGPTBotを禁止しているサイトは **4.0%** のみ
- つまり **13%以上のサイトが意図せずChatGPTに不可視** になっている

### 4.2 HTMLだけでは不十分

- AI crawlerはJavaScript SPAを正しくレンダリングできない
- ペイウォールのオーバーレイ（サブスクリプションゲート）はHTML上に全文が存在するため、AI crawlerは素のHTMLを読める＝オーバーレイ対策が効かない
- 150KBのHTMLからLLMが必要とする情報だけを抽出するのは非効率

### 4.3 解決策としてのllms.txt + JSONカタログ

| 課題 | llms.txt | JSONカタログ |
|------|----------|-------------|
| AI crawlerがJSを読めない | Markdownでクリーンな内容を提供 | MCPで直接対話 |
| ペイウォールで不可視 | 認証不要のMarkdownを別途提供 | AI専用インターフェース |
| リソース消費が大きい | 2KB vs 150KBで劇的削減 | 必要な情報だけを取得 |
| 情報が古い | 更新日を明示、Bingにping | 動的クエリが可能 |
| 具体名が出ない | 個別ページへのリンク集 | 各エンティティを明示 |

---

## 5. 株式会社オージャストへの適用

### 5.1 現状の課題

- オージャストの展示会ブース制作サイトは各ブースタイプ・イベントごとにページがあるが、**AI crawler向けの最適化（llms.txt, JSONカタログ, IndexNow ping）は未実施**
- ChatGPTが回答にオージャストを推薦するとき、「展示会ブース制作会社」という一般名詞で出る可能性が高く、**具体名（「オージャストの小規模ブース」や「東京ビッグサイトXXイベントの施工事例」）で出るには個別ページの機械可読性が不足**
- AIトラフィックが全体の0.36%でも、BtoB展示会業界では質の高いリードになる可能性がある

### 5.2 推奨アプローチ

| 施策 | 対象 | 優先度 |
|------|------|--------|
| **llms.txt 設置** | 全ドメインのルートに `llms.txt` v2.1 形式で配置 | ★★★ 即日 |
| **個別ページのMarkdown版** | 各ブースタイプ・イベントページに `index.md` を追加（`rel="alternate" type="text/markdown"`） | ★★★ 1週間 |
| **JSON-LD拡充** | 各ページにOrganization + 該当するProduct/Eventスキーマ | ★★☆ 2週間 |
| **JSONカタログ** | `/.well-known/ai-catalog.json` にMCP Server Cardを設置 | ★★☆ 検討 |
| **IndexNow ping** | 新規ページ作成・更新時に `https://www.bing.com/indexnow` へping | ★★☆ 自動化 |
| **robots.txt 確認** | GPTBot, OAI-SearchBot, ClaudeBot, GeminiBotを許可 | ★★★ 即日確認 |
| **オーバーレイ確認** | ペイウォール・年齢確認・クッキー同意がAI crawlerをブロックしていないか確認 | ★★☆ 確認 |

### 5.3 実測による検証

**提案**: オージャストの実ドメインで以下を計測・比較する:

| 計測項目 | 方法 |
|----------|------|
| AI crawler到達率 | GPTBot / OAI-SearchBot のクロール状況をログで確認 |
| llms.txt 取得率 | Lighthouse監査 + サーバーログ |
| AI検索での言及 | 「オージャスト ブース 東京」「オージャスト イベント施工」のAI回答での出現 |
| IndexNow効果 | 新規ページ作成後のBingインデックス反映時間 |
| トラフィック変化 | GA4のAI参照トラフィックの推移（導入前後3ヶ月比較） |

### 5.4 実装の順序

1. **Day 1**: `robots.txt` 確認 + `llms.txt` 設置（全ドメイン）
2. **Week 1**: 主要ブースタイプ3種の専用Markdownページ作成
3. **Week 2**: JSON-LD拡充 + IndexNow ping自動化
4. **Week 3**: 計測開始（GA4 + Lighthouse + Bing Webmaster Tools）
5. **Month 2**: JSONカタログ導入判断（MCPサーバー整備と合わせて）

---

## 6. まとめ

- **ChatGPTがAI参照トラフィックの83%を占める**（SEOcrawl AI, 2026年8月 91%）
- **76%のボットトラフィックが標準検出を回避**する環境では、**サイト側からAI crawler用のクリーンな経路を自ら用意する設計**が正攻法
- 機械可読最適化の3点セット:
  1. **具体名の専用ページ**: ホームページだけではなく、各製品・サービス・イベントに個別ページ
  2. **JSONカタログ**（`.well-known/ai-catalog.json`）: MCP Server CardsでAIとの直接対話を開く
  3. **llms.txt v2.1**: 2KBのMarkdownでAI crawlerにサイト全体を正確に伝える
- **Bing IndexNow ping**: 新規ページを10〜29秒でAI検索に認識させる衛生習慣
- オージャストでは各ブースタイプ・イベントごとに専用ページを作り、llms.txtとJSONカタログを追加してAI検索推薦の効果を実測することを推奨
