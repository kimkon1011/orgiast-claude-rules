# AIニュース提案 [X-0117]: SEOFOMO Optimized Pages — SEO/AI検索向けページ最適化リソースの活用

**「24テンプレート・281要素の対話型アノテーションリソース」— 実際のページ要素をクリックしながらSEO・AI Search・AI Agentsの最適化を学び、自社ページに再現可能な改善を計画する。**

観測日: 2026-12-16
出典: https://examples.seofomo.co/（Aleyda Solis / Orainti & SEOFOMO）

---

## 1. リソース概要

**SEOFOMO Optimized Pages Examples** は、Aleyda Solis（Orainti / SEOFOMO）が公開する無料の対話型リファレンスサイト。**実際のページにピンク色の番号付きアノテーションを配置**し、各要素をクリックすると最適化の内容・理由・実装方法・検証方法が表示される。

### 数値
- **24ページ**（発表時）→ **49ページ・6サイト種別・574ラベル**に拡張済み
- **24テンプレート**: 3カテゴリ（Ecommerce 8 + SaaS 9 + Publisher 7）のページ種別
- **281要素**: 各ページの注釈付き要素（発表時点。現在は574に拡大）

### サイト種別とページ

| カテゴリ | ページ種別 | 件数 |
|---------|-----------|------|
| 🛍️ **Ecommerce** | Home, Category, Facet, Brand, Product, Buying Guide, Delivery & Returns, Checkout | 8 |
| 💻 **SaaS** | Home, Feature, Solution, Audience, Integration, **Pricing**, Comparison, Case Study, Help Article | 9 |
| 📰 **Publisher** | Home, Topic Hub, Article, News Article, How-to Guide, Review Roundup, **Author Page** | 7 |

※現在は Marketplace / Accounting Firm / Local Bakery の3種別が追加され、計6種別49ページ。

---

## 2. 使い方（対話的操作）

1. **ページを選ぶ**: トップページまたはヘッダーのメニューから、自分のサイトに最も近いページ種別を選ぶ
2. **ピンクラベルをクリック**: 各ページに配置されたピンク色の番号付きラベルをクリック
3. **最適化内容を確認**: クリックで表示されるパネルで以下を確認できる
   - **最適化内容**: その要素の最適化の内容と理由
   - **対象**: SEO / AI Search / AI Agents のどれに効くか
   - **推奨カテゴリ**: Google requirement / Google guidance / Web standard / Law or regulation / Good practice
   - **SEOとAI Searchの違い**: 両者で最適化が異なる箇所は差分が明記
   - **検証方法**: 公式ドキュメントへのリンク付き（Google, Bing, OpenAI, Perplexity, W3C等）
4. **フィルタとエクスポート**: 推奨事項をフィルタリングし、チェックリストとしてコピー可能
5. **ガイドツアー**: 各ページに「ガイドツアー」機能があり、重要なラベルを順に案内

---

## 3. 主要ページのアノテーション詳細

### 3.1 Ecommerce Product Page（29ラベル）

| ラベル | 最適化内容 | 対象 | 検証方法 |
|--------|-----------|------|---------|
| 1 | Static, descriptive URL（静的な説明的URL） | SEO / AI Search | URL構造チェック |
| 2 | Indexable page with content in raw HTML（生HTMLにコンテンツ） | SEO / AI Search / AI Agents | Google Cache / URL Inspection |
| 3 | Descriptive title & meta description | SEO / AI Search | SERPプレビューチェック |
| 4 | One H1 and descriptive H2s | SEO / AI Search | 見出し構造チェック |
| 5 | Breadcrumbs with crawlable links | SEO / AI Search | パンくずリスト検証 |
| 6 | Comprehensive image gallery with alt text | SEO / AI Search | alt属性チェック |
| 7 | Price, variants & stock shown as text（テキスト表記） | SEO / AI Search / AI Agents | 構造化データとの一致検証 |
| 8 | Delivery & returns info | SEO / AI Search | FAQ構造化データ |
| 9 | Key features summary（特徴の要約） | AI Search / AI Agents | 箇条書きの存在確認 |
| 10 | Specifications table（仕様表） | AI Search | テーブル構造の検証 |
| 11 | Size & fit guidance | AI Search / AI Agents | ガイダンステキスト確認 |
| 12 | Rating summary with distribution | SEO / AI Search | AggregateRating構造化データ |
| 13 | Matching data across page, structured data & feeds | SEO / AI Search / AI Agents | 構造化データテスト |
| 14 | Fast, stable page（Core Web Vitals） | SEO | PageSpeed Insights |

**AI Search特有のポイント**: 価格・在庫・バリアント情報は**テキストとして表示**されていることが必須。画像だけの価格表やJSレンダリング依存の在庫表示は、AIクローラーが読めない。

### 3.2 SaaS Pricing Page（12ラベル）

| ラベル | 最適化内容 | 対象 |
|--------|-----------|------|
| 1 | Public prices, terms & limits as text（公開価格・条件をテキストで） | SEO / AI Search / AI Agents |
| 2 | Feature comparison table（機能比較表） | AI Search |
| 3 | FAQ section for pricing questions | AI Search / AI Agents |
| 4 | Clear CTA with context（CTAとその背景説明） | SEO |
| 5 | Plan names as descriptive text | SEO / AI Search |
| 6 | Money-back guarantee / trial info | AI Search / AI Agents |
| 7 | Customer proof / logos | SEO |
| 8 | Structured data (Product / SoftwareApplication) | SEO / AI Search |
| 9 | Mobile-responsive pricing table | SEO |
| 10 | Load time optimization | SEO |
| 11 | Internal links to feature pages | SEO / AI Search |
| 12 | Contact / sales info | AI Agents |

**AI Search特有のポイント**: 価格表が画像だけの場合、AIが正確な価格を引用できない。**テキスト表＋構造化データ**の組み合わせが必須。AIエージェントが価格を比較してレコメンドするシナリオでは、Plan名・価格・制限が機械可読でなければならない。

### 3.3 Publisher Author Page（10ラベル）

| ラベル | 最適化内容 | 対象 |
|--------|-----------|------|
| 1 | Author name & photo（実名・写真） | EEAT / SEO / AI Search |
| 2 | Credentials & expertise（資格・専門分野） | EEAT / AI Search / AI Agents |
| 3 | Bio with experience（経歴・実績） | EEAT / AI Search |
| 4 | Published articles list（執筆記事一覧） | EEAT / SEO |
| 5 | Social proof / external validation | EEAT |
| 6 | Person structured data | SEO / AI Search |
| 7 | sameAs links to external profiles | EEAT / AI Search |
| 8 | Contact / affiliation info | EEAT / AI Agents |
| 9 | Topical expertise signals（専門性シグナル） | EEAT / AI Search |
| 10 | Reviewed / updated dates | EEAT / AI Search |

**AI Search特有のポイント**: AI検索では「誰が書いたか」の信頼性シグナルが重要。Person + sameAs 構造化データで外部プロフィールと紐付けると、AIが著者の専門性を評価しやすくなる。GoogleのEEAT評価にも直結。

### 3.4 Publisher Article Page（ラベル多数）

| 主要ラベル | 最適化内容 | 対象 |
|-----------|-----------|------|
| 1 | Clear headline with H1 | SEO / AI Search |
| 2 | Author byline with link to author page | EEAT / AI Search |
| 3 | Publication date + last updated | EEAT / AI Search |
| 4 | Article structured data (NewsArticle / Article) | SEO / AI Search |
| 5 | Main content in raw HTML（JS rendering不要） | AI Search |
| 6 | Internal links to related content | SEO / AI Search |
| 7 | External links to authoritative sources | EEAT |
| 8 | Table of contents for long articles | SEO / AI Search / AI Agents |
| 9 | Images with descriptive alt text | SEO |
| 10 | FAQ schema for Q&A sections | AI Search / AI Agents |

---

## 4. オージャストへの適用

### 4.1 展示会ブース制作の事例ページ

オージャストの事例ページ（展示会ブース制作の実績一覧・詳細）に以下の最適化を適用する。

#### 優先度: 高

| # | 最適化 | 対象ページ | 対象 | 検証方法 |
|---|--------|-----------|------|---------|
| 1 | **各事例に生HTMLで説明テキスト**（画像だけで終わらせない） | 事例詳細ページ | AI Search / AI Agents | テキスト抽出チェック |
| 2 | **事例カテゴリのファセット/フィルタ**をリンク化（JSのみにしない） | 事例一覧ページ | SEO / AI Search | JSオフでの動作確認 |
| 3 | **制作実績の数値データ**（工期・規模・来場者数等）をテキスト表記 | 事例詳細ページ | AI Search / AI Agents | 構造化データテスト |
| 4 | BreadcrumbList 構造化データの実装 | 全事例ページ | SEO / AI Search | Google SDテスト |
| 5 | 各事例に「この事例で解決した課題」の要約文を冒頭に配置 | 事例詳細ページ | AI Search | プレビューチェック |
| 6 | 制作プロセス（企画→設計→施工→撤去）のステップをテキストで明示 | 事例詳細ページ | AI Search / AI Agents | 目次構造の確認 |

#### 優先度: 中

| # | 最適化 | 対象ページ | 対象 |
|---|--------|-----------|------|
| 7 | 事例のサムネイルに説明的なalt属性（alt="東京ビッグサイト・A社ブース 施工事例"） | 事例一覧・詳細 | SEO |
| 8 | 事例ページ間の内部リンク最適化（「関連事例」セクションの設置） | 事例詳細ページ | SEO / AI Search |
| 9 | 各事例の見出し構造（H1→H2→H3）の整理 | 事例詳細ページ | SEO / AI Search |
| 10 | 制作実績の構造化データ（CreativeWork / Service 等） | 事例詳細ページ | SEO / AI Search |

### 4.2 イベント情報ページ

| # | 最適化 | 対象 | 検証方法 |
|---|--------|------|---------|
| 1 | **イベントの日時・場所をテキストで明示**（画像内テキスト不可） | AI Search / AI Agents | テキスト抽出 |
| 2 | Event 構造化データの完全実装（日時・場所・主催者・URL） | SEO / AI Search | Google SDテスト |
| 3 | **出展ブース情報**（小間番号・規模・展示内容）をテキスト表記 | AI Search / AI Agents | 構造化データとの一致確認 |
| 4 | イベントページにパンくずリストと関連イベントへの内部リンク | SEO / AI Search | パンくずチェック |
| 5 | 過去イベントのレポート/写真をアーカイブとしてテキスト付きで残す | EEAT / AI Search | アーカイブ構造の確認 |
| 6 | FAQ構造化データ（よくある質問：ブースの規模・搬入・設営時間等） | AI Search / AI Agents | FAQ構造化データテスト |
| 7 | イベント終了後もページを削除せず「終了」マーク＋次回予告を追記 | SEO / AI Search | リダイレクトチェック |

### 4.3 全社共通（全ページ）

| # | 最適化 | 対象 | 出典 |
|---|--------|------|------|
| 1 | Organization + LocalBusiness 構造化データ | SEO / AI Search | Google SDガイド |
| 2 | llms.txt の整備（AIクローラー向けサイトマップ） | AI Search / AI Agents | llmstxt.org |
| 3 | robots.txt での主要AIクローラー許可（ClaudeBot, GPTBot, OAI-SearchBot等） | AI Search | 各社公式ドキュメント |
| 4 | 主要テキストは生HTMLに含める（JSレンダリング依存を減らす） | AI Search | Google AI Mode ドキュメント |
| 5 | ページごとに「このページが解決する問い」を冒頭2-4文で記述 | AI Search / AI Agents | Perplexity / ChatGPT引用パターン分析 |
| 6 | Core Web Vitals の継続的監視と改善 | SEO | PageSpeed Insights |

---

## 5. 関連リソース

- **メインサイト**: https://examples.seofomo.co/ — 対話型アノテーションリソース
- **AIエージェント向けチェックリスト**: https://checklists.seofomo.co/agentic/ — Agentic findability チェックリスト
- **作者**: Aleyda Solis — SEO & AI Search Consultant（Orainti）
- **参考**: Google 検索セントラル / Bing Webmaster Tools / OpenAI GPTBot ドキュメント / Perplexity Publisher Program / W3C 構造化データ

---

## 6. 結論

SEOFOMO Optimized Pages Examples は、SEOとAI Searchの最適化を**実際のページ要素レベルで学べる**唯一のリソース。24テンプレート・281要素（現在は49ページ・574要素に拡大）のアノテーションを通じて、各要素がSEO / AI Search / AI Agentsのどれに効くか、公式ドキュメントへのリンク付きで確認できる。

オージャストでは、このリソースを使って以下を実施する:
1. **事例ページ**のテキスト構造化（画像依存からの脱却）
2. **イベント情報ページ**のEvent構造化データ実装とAIクローラー対応
3. **全社共通の構造化データ**（Organization / LocalBusiness）とllms.txt整備
4. AI Search向けの「冒頭2-4文の直接回答」パターンの全ページ導入

これらの最適化により、GoogleのAI Overviews・ChatGPT Search・Perplexity・Claude等のAI検索での引用を増やし、展示会ブース制作の問い合わせ獲得につなげる。

---

*「判断材料は聞かれる前に調べる」— 本調査は2026-12-16時点の情報に基づきます。*