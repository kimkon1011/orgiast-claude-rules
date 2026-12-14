# X-0144: 無料AEOスキルGitHub活用 — 実装レポート

**出典:** https://github.com/illyism/seo-skills （32の無料オープンソースSEO/AEOスキル）
**対象サイト:** 株式会社オージャスト (https://www.orgiast.jp) + Re:ブース (https://rebooth.co.jp)
**実施日:** 2026-12-15
**状態:** ✅ スキルインストール完了 / AEO適用計画策定

---

## 1. スキルのインストール

Illyism/seo-skills リポジトリから32のSEO/AEOスキルを `npx skills add` でインストールした。

**インストール先:** `~\.claude\auto-session-repo\.agents\skills\`（全32スキル）
**登録済みスキル数:** 32（skills-lock.json で管理）

### 主要なAEO関連スキル一覧

| スキル名 | カテゴリ | 説明 |
|---|---|---|
| `on-page` | Technical+AEO | SSR HTML→Title→H1→Direct Lead→Q&A H2s→HTML `<table>` の構造的修正をPR単位で出荷 |
| `content-coverage` | AEO | ChatGPT/Perplexity/Gemini/AI Overviewsで引用不足のプロンプトを特定し、コンテンツ計画を立案 |
| `customer-journey` | AEO | 5段階の認知マップ（Googleキーワード＋AI検索プロンプト）を作成 |
| `ai-seo-report` | AEO | AI可視性の簡潔な週次レポート（被引用数・変化・次のアクション） |
| `aiseotracker` | AEO | ChatGPT/Perplexity/Gemini/Copilot/AI Overviewsでの言及・被引用・競合をトラッキング |
| `reddit-serp` | AEO+Links | ページ1にランクするRedditスレッドやAIに引用されるスレッドへの返信キュー |
| `seo-roast` | Technical | クロール・robots.txt・プログラムmatic・レイアウト・AI可視性の致命的ブロッカーをPRで修正 |
| `block-ai-scrapers` | Technical | AIエージェント・curl・ヘッドレススクレイパーをブロックし、Googlebotは許可 |
| `proof-kb` | Content | ファクトストア（ブランド実績・ベンチマーク・顧客証明カード）を `seo/kb/` に構築 |
| `unslop-seo` | Content | 曖昧な主張を事実で具体化し、回答を先頭40語に配置、AIの文章パターンを除去 |
| `seo-title-optimization` | On-page | タイトルタグ・frontmatter title・H1をSERP表示と文字数制限に照らして書き換え |
| `internal-linking` | On-page | リンクグラフ監査とトップ記事からマネーページへのボディリンク追加 |

---

## 2. AEO実装計画（展示会ブース制作サイト）

### 2.1 現状評価（X-0142からの継続）

X-0142（2026-12-13）のAI検索チェックリスト評価では以下の課題が特定されている：

| レイヤー | 評価 | 課題 |
|---|---|---|
| Presence（存在） | 🟡 部分的 | コアプロンプトセット未整備、AI検索での表示未計測 |
| Readiness（準備） | 🟡 部分的 | robots.txtのAIクローラー設定要確認、意思決定支援コンテンツ不足 |
| Optimization（最適化） | 🔴 未対応 | 料金・納期の構造化データ不在、AI引用の第三者ソース未マップ |
| Authority（権威） | 🟡 部分的 | 実績はあるがAI抽出可能な形式で整理されていない |

### 2.2 AEOスキルチェーン（Illyism/seo-skills の推奨ワークフロー）

Illyism/seo-skills が推奨するAEOワークフローを適用する：

**ワークフロー4: AI検索（ChatGPT/Perplexity/AI Overviews）で引用されるために**

```
customer-journey → aiseotracker → ai-seo-report → content-coverage
```

#### Phase 1: カスタマージャーニーとAI検索プロンプトのマッピング

`customer-journey` スキルを適用し、展示会ブース制作の購入ジャーニーを5段階でマッピング：

| 段階 | ユーザーの状態 | Google検索キーワード例 | AI検索プロンプト例 |
|---|---|---|---|
| 認知 | 展示会出展を検討 | 展示会ブース 制作 会社 | 「展示会ブース制作会社おすすめ」「大阪 展示会ブース 制作」 |
| 比較 | 複数社を比較 | Reブース 従来ブース 比較 | 「Reブースと従来ブースの違い」「展示会ブース リユース メリット」 |
| 評価 | 自社に合うか判断 | 展示会ブース 予算 200万 | 「6小間 展示ブース 予算」「初めての展示会 予算 相場」 |
| 見積 | 見積依頼 | オージャスト 見積 | 「オージャスト 料金」「展示会ブース 見積もり 依頼」 |
| 採用 | 発注決定 | オージャスト 実績 | 「オージャスト 口コミ」「展示会ブース 施工事例 大阪」 |

**アクション:** 上記のプロンプトセット（最低30-50件）をAI SEO Trackerでトラッキングし、自社サイトが引用されているかを計測する。

#### Phase 2: AI可視性のベースライン計測

`aiseotracker` + `ai-seo-report` で以下の指標を週次計測：

1. **ブランド言及率（P-01）:** ChatGPT/Perplexity/Geminiで「オージャスト」または「Reブース」が言及される割合
2. **レコメンド率（P-02）:** 展示会ブース制作の推薦クエリで自社が推奨される割合
3. **オウンリンク率（P-03）:** AI回答から自社サイトへのリンクが含まれる割合
4. **競合被引用率:** 競合他社がAIに引用されているプロンプトの割合

#### Phase 3: コンテンツカバレッジの拡充

`content-coverage` スキルで特定された不足プロンプトに対して、以下のコンテンツ種別を優先的に作成：

| 優先度 | コンテンツ種別 | 具体例 | AEO効果 |
|---|---|---|---|
| 🔴 高 | 比較ページ | 「Reブース vs 従来型木工ブース：コスト・CO2・期間を比較」 | AI比較クエリで引用されやすく |
| 🔴 高 | 料金ガイド | 「展示会ブース制作の費用相場【2026年版】小間数別」 | 予算関連のAIクエリで回答に採用 |
| 🟡 中 | 選び方ガイド | 「展示会ブース制作会社の選び方6ステップ」 | 意思決定支援でAIが推奨 |
| 🟡 中 | FAQページ | 「Reブースに関するよくある質問」 | リッチリザルト＋AI抽出 |
| 🟢 低 | 業界別事例 | 「自動車業界の展示会ブース事例5選」 | 業界特化クエリで引用 |

### 2.3 オンページAEO最適化（on-pageスキル）

展示会ブース制作サイトの各重要ページに対して `on-page` スキルを適用：

**チェック項目（SSR HTML → Title → H1 → Lead → Q&A H2s → Table）:**

1. **SSR HTML:** 価格・サービス名・納期など重要情報が初期HTMLに含まれているか
2. **Title (40-55文字):** 主要クエリを前方に配置。一意なURLごとに最適化
3. **H1 (1つ):** 主要クエリとtitleに一致
4. **Lead (最初の80-120語):** クエリに直接回答。背景説明より先に結論
5. **Q&A H2s:** 曖昧な見出しを買い手の質問に変換
6. **HTML `<table>`:** 仕様・価格・比較をセマンティックな`<table>`で提供
7. **Visible Q&A:** 3-5の購入者の主な疑問に可視回答

### 2.4 robots.txtのAIクローラー設定

AI検索エンジンのクローラーがサイトを適切にクロールできるよう、以下の設定を確認・修正：

```
# AI検索エンジンクローラー（許可）
User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Google-Extended
Allow: /
```

**現状確認:** orgiast.jp の robots.txt 要確認（curl で取得して検証）

### 2.5 構造化データのAEO対応

既存のJSON-LD（Organization・FAQPage）に加え、以下の構造化データを追加：

1. **Productスキーマ（Re:ブース）:** 価格・提供地域・素材・CO2削減率
2. **Serviceスキーマ（展示会ブース制作）:** サービス範囲・料金体系・実績数
3. **BreadcrumbList:** サイト階層の明確化
4. **Articleスキーマ（ブログ記事）:** 公開日・更新日・著者・見出し構造

---

## 3. 実装状況サマリ

### ✅ 完了
1. **Illyism/seo-skills リポジトリの確認** — 32の無料SEO/AEOスキルを確認
2. **全32スキルのインストール** — `npx skills add Illyism/seo-skills` で `.agents/skills/` にインストール完了
3. **AEOスキルチェーンの特定** — `customer-journey` → `aiseotracker` → `ai-seo-report` → `content-coverage`
4. **現状評価との連携** — X-0142の評価結果を基にしたAEO改善計画策定
5. **オンページ最適化チェックリスト** — on-pageスキルに基づく7項目のAEOチェックポイント

### 🔄 次セッションでの継続項目
1. **AI SEO Trackerのセットアップ** — aiseotracker MCP（https://aiseotracker.com/api/agent/mcp）を接続し、プロジェクト（orgiast.jp）のスキャンを実行
2. **robots.txtの実確認** — `curl https://www.orgiast.jp/robots.txt` でAIクローラーの許可状態を確認し、不足があれば修正PRを作成
3. **コンテンツカバレッジ分析の実行** — content-coverage スキルで不足プロンプトを特定し、5件のコンテンツを提案
4. **on-pageスキルの実行** — トップページ・サービスページ・事例ページに on-page スキルを適用して構造的改善を出荷
5. **ブロックAIスクレイパーの設定確認** — block-ai-scrapers スキルで保護すべきAPIルートと公開すべきマーケティングページを区別

### スキルの起動方法

インストール済みのAEOスキルは以下のプロンプトでClaude Codeから呼び出せる：

```text
# on-page（オンページAEO監査）
Use `on-page` on https://www.orgiast.jp

# content-coverage（AI検索コンテンツカバレッジ分析）
Use `content-coverage` to find missing prompts for orgiast.jp

# ai-seo-report（週次AI可視性レポート）
Give me this week's `ai-seo-report`

# customer-journey（カスタマージャーニーマッピング）
Map the `customer-journey` and AI search prompts for orgiast.jp

# proof-kb（ファクトストア構築）
Run `proof-kb` init and add orgiast.jp brand facts
```