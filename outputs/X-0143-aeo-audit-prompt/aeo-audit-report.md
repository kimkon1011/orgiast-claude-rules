# AEO監査レポート：株式会社オージャスト

> **監査手法:** AEO Page Audit（10シグナル評価）+ 技術的アクセス性監査 + AI引用可能性分析  
> **監査日:** 2026-12-15  
> **対象:** https://www.orgiast.jp + https://rebooth.co.jp  
> **実測方法:** curl + LLM (Claude) による実監査

---

## 1. 10シグナルAEO Page Audit

### 1.1 株式会社オージャスト公式 (https://www.orgiast.jp)

| # | シグナル | スコア (0-10) | 改善案 |
|---|---------|:----------:|--------|
| 1 | **Direct answer in first 200 words** | 3 | 冒頭200語がナビゲーションで占められ、直接回答がない。最初の文章で「展示会ブース制作と社内イベント企画を一括対応」と述べるべき |
| 2 | **Question-based H1/H2s** | 4 | H2相当の見出しが「サービス」「新着コンテンツ」など説明型。買い手の質問形（「展示会ブース制作の費用は？」）に変更する |
| 3 | **FAQPage or HowTo schema** | 8 | FAQPage JSON-LD が3件のQ&Aを提供（スコア8、ただし質問数を増やせる） |
| 4 | **Article/BlogPosting schema** | 0 | 個別記事/実績ページにArticleスキーマが未実装。著者・公開日・更新日のJSON-LDを追加 |
| 5 | **Speakable markup** | 0 | Speakableマークアップが未実装。FAQPageの質問にSpeakableを追加 |
| 6 | **Extractable stats and numbers** | 7 | 「全国7拠点」「CO2 77%削減」「2回目以降65〜75%」など抽出可能な数値あり。FAQ内のみなので本文でも明示 |
| 7 | **Entity signals (Organization, sameAs)** | 8 | Organization JSON-LD にsameAsあり。業種固有型（GeneralContractor等）への具体化余地あり |
| 8 | **Internal links to related answers** | 6 | トップページからサービス・実績ページへのリンクはあるが、FAQの各回答へのディープリンクがない |
| 9 | **External citations** | 2 | ISO 14067への言及はあるが、出典URLの明示や外部権威サイトへの引用リンクが不足 |
| 10 | **Freshness / dateModified** | 5 | FAQPageに更新日なし。OrganizationにfoundingDateはあるが、各コンテンツの最終更新日が不明 |

**総合スコア: 43/100** — AEO改善の余地が大きい。特に直接回答（#1）、見出し構造（#2）、Articleスキーマ（#4）の優先度が高い。

### 1.2 Re:ブース (https://rebooth.co.jp)

| # | シグナル | スコア (0-10) | 改善案 |
|---|---------|:----------:|--------|
| 1 | **Direct answer in first 200 words** | 6 | メタディスクリプションで「再利用可能な展示会ブース」と明確に述べているが、本文冒頭でも直接回答が必要 |
| 2 | **Question-based H1/H2s** | 5 | タイトルは明確だが、本文の見出しを買い手の質問形に最適化する余地あり |
| 3 | **FAQPage or HowTo schema** | 0 | FAQPage JSON-LD が未実装。よくある質問を構造化データで提供する |
| 4 | **Article/BlogPosting schema** | 0 | Article/BlogPostingスキーマが未実装 |
| 5 | **Speakable markup** | 0 | Speakableマークアップが未実装 |
| 6 | **Extractable stats and numbers** | 5 | 「CO2約77%削減」「木工比コスト約40%減」などの数値はあるが、価格帯の明示がない |
| 7 | **Entity signals (Organization, sameAs)** | 0 | Organization JSON-LD が未実装 |
| 8 | **Internal links** | 6 | 実績・コラムへの内部リンクはある |
| 9 | **External citations** | 2 | ISO 14067等の外部規格への引用が不足 |
| 10 | **Freshness / dateModified** | 4 | 記事のmeta更新日はあるが、構造化データに反映されていない |

**総合スコア: 28/100** — 優先度: Organization/FAQPage JSON-LDの追加、直接回答の最適化。

---

## 2. 技術的アクセス性監査

| チェック項目 | www.orgiast.jp | rebooth.co.jp |
|-------------|:--------------:|:-------------:|
| robots.txt AIクローラー許可 | ❌ `User-agent: *` のみ。AIクローラー個別許可なし | ❌ `User-agent: *` のみ |
| llms.txt 存在確認 | ❌ なし | ❌ なし |
| SSR HTML 本文 | ✅ 主要コンテンツは初期HTMLに含まれる | ✅ 初期HTMLに含まれる |
| Viewport meta | ✅ 設定あり | ✅ 設定あり |
| Canonical URL | ✅ あり | ✅ あり |
| Sitemap参照 | ✅ robots.txtに記載 | ❌ robots.txtにsitemap記載なし |
| HTTP 200 OK | ✅ 200 | ✅ 200 |
| 構造化データ有無 | ✅ Organization + WebSite + FAQPage | ❌ なし |
| ページ重量 | ⚠️ SmartSlider等でCSS/JS多い | ⚠️ 改善余地あり |

### robots.txt AIクローラー設定（修正案）

両サイトとも `User-agent: *` のみでAIクローラーが明示許可されていない。以下の設定を追加する：

```txt
# AI検索エンジンクローラー（明示許可）
User-agent: OAI-SearchBot
Allow: /
Disallow: /wp/wp-admin/

User-agent: ChatGPT-User
Allow: /
Disallow: /wp/wp-admin/

User-agent: PerplexityBot
Allow: /
Disallow: /wp/wp-admin/

User-agent: ClaudeBot
Allow: /
Disallow: /wp/wp-admin/

User-agent: Google-Extended
Allow: /
Disallow: /wp/wp-admin/
```

---

## 3. AI引用可能性分析

### 3.1 買い手プロンプトカバレッジ（orgiast.jp）

| # | 買い手のAI質問 | 引用可能性 | ギャップ | 優先度 |
|---|---------------|:---------:|---------|:-----:|
| 1 | 展示会ブース制作会社のおすすめは？ | Partial | 比較ページがない。実績一覧はあるが「なぜ選ぶか」の理由付け不足 | 🔴 High |
| 2 | 大阪で展示会ブース制作を依頼できる会社は？ | Partial | 所在地は記載あるが、地域特化ページがない | 🔴 High |
| 3 | 展示会ブースの制作費用の相場は？ | No | 価格帯がどこにも書かれていない。FAQにも金額なし | 🔴 High |
| 4 | 再利用できる展示会ブースって何？ | Partial | Re:ブースの説明はあるが、FAQ内のみで独立ページがない | 🟡 Medium |
| 5 | 展示会ブース制作と社内イベント企画の違いは？ | No | 両方提供しているが、比較・使い分けの説明がない | 🟡 Medium |
| 6 | オージャストの実績や評判は？ | Partial | 実績一覧はあるが、口コミ・レビュー・第三者評価が不足 | 🟡 Medium |
| 7 | サステナブルな展示会出展をするには？ | Partial | FAQでCO2 77%削減に言及。独立したサステナビリティページが必要 | 🟡 Medium |
| 8 | 小間数別の展示会ブースの予算目安は？ | No | 小間数（1小間・2小間・6小間など）の価格帯が不明 | 🔴 High |
| 9 | 展示会ブースの制作期間はどのくらい？ | No | 納期・制作期間の記載がない | 🟡 Medium |
| 10 | オージャストと他社（乃村工藝社・丹青社など）の違いは？ | No | 競合比較コンテンツがない。Re:ブースの差別化点はあるが総合比較がない | 🔴 High |

### 3.2 買い手プロンプトカバレッジ（rebooth.co.jp）

| # | 買い手のAI質問 | 引用可能性 | ギャップ | 優先度 |
|---|---------------|:---------:|---------|:-----:|
| 1 | Reブースって何？費用は？ | Partial | コンセプト説明はあるが、価格帯がない | 🔴 High |
| 2 | 従来の木工ブースと比べてどれくらい安い？ | Partial | 「コスト約40%減」の記載はあるが、金額ベースの比較がない | 🟡 Medium |
| 3 | Reブースは何回使えるの？ | No | 再利用可能回数の記載がない | 🟡 Medium |
| 4 | Reブースのデザインの自由度は？ | No | カスタマイズ範囲の説明がない | 🟡 Medium |

---

## 4. 優先修正項目

### 🔴 高優先度（即日対応）

| # | 項目 | 対象 | 対応内容 |
|---|------|------|---------|
| A-1 | robots.txt AIクローラー許可 | 両サイト | OAI-SearchBot、ChatGPT-User、PerplexityBot、ClaudeBot、Google-Extended を明示許可 |
| A-2 | 直接回答の最適化 | orgiast.jp | トップページ冒頭2-4文で「展示会ブース制作と社内イベント企画の一括対応」を明示 |
| A-3 | Organization JSON-LD追加 | rebooth.co.jp | Organization + FAQPage の構造化データを追加 |
| A-4 | Article/BlogPosting schema | orgiast.jp | 実績・コラムの個別ページにArticle JSON-LD追加 |

### 🟡 中優先度（今週中）

| # | 項目 | 対象 | 対応内容 |
|---|------|------|---------|
| B-1 | llms.txt 作成 | 両サイト | AI向けサイト概要ファイルを追加 |
| B-2 | FAQPage JSON-LD拡充 | orgiast.jp | 現在3件→10件以上に拡充 |
| B-3 | 価格帯の公開 | 両サイト | 概算レンジ（小間数別）をテキストで記載 |
| B-4 | 比較コンテンツ作成 | orgiast.jp | 「Re:ブース vs 従来ブース」の比較ページ |

### 🟢 低優先度（計画的対応）

| # | 項目 | 対象 | 対応内容 |
|---|------|------|---------|
| C-1 | Speakable markup追加 | orgiast.jp | FAQPageの質問にSpeakableマークアップ |
| C-2 | 外部引用の追加 | 両サイト | ISO 14067等への出典リンクを明示 |
| C-3 | 更新日の明示 | orgiast.jp | FAQPage等にdateModifiedを追加 |
| C-4 | サステナビリティページ | orgiast.jp | CO2削減・Scope3対応の独立ページ |

---

## 5. 実測コスト

| 項目 | 所要時間 | コスト |
|------|---------|:------:|
| curl 4連発（robots.txt / JSON-LD / sitemap / llms.txt） | 5分 | $0（CLI） |
| AEO Page Audit（10シグナル評価） | 1回 $0.05-0.10 | LLM API |
| AI引用可能性分析（10質問×2サイト） | 1回 $0.10-0.20 | LLM API |
| 月次再監査（全セット） | $0.30-0.50/月 | LLM API |

**初期監査コスト: 約$0.50**（Claude Opus利用時）
**月次再監査: 約$0.30-0.50**（Gemini/DeepSeek利用でさらに低減可）

---

## 6. 推奨AEOワークフロー

```
月次ループ:
  1. curl 4連発（5分）→ 技術的アクセス性確認
  2. AEO Page Audit（10シグナル）→ 改善点の特定
  3. AI引用可能性分析 → コンテンツギャップの特定
  4. 修正適用（robots.txt / JSON-LD / 直接回答 / コンテンツ追加）
  5. 90日後にベースライン再測定（10質問×3エンジン）

四半期ループ:
  1. 全AEOプロンプト再実行
  2. 前回との差分比較
  3. 競合分析の更新
  4. 構造化データの拡充
```
