# X-0135: AEO × SEO × UI Automation — AIコーディングサイトの可視性と再現性監査

> 2026-12-08 調査。自動セッションによる調査。
> 参照: [review-seo SKILL.md](https://github.com/Cloud-Officer/claude-code-plugin-dev/blob/master/skills/review-seo/SKILL.md) — 包括的SEO/GEO監査スキル

## 概要

2026年、AIコーディングエージェント（Claude Code, Cursor, Copilot, Gemini CLI）向けのコンテンツ最適化「Agentic Engine Optimization（AEO）」が登場し、従来のSEO・GEOと統合されつつある。同時に、UI自動化フレームワークがSEO監査・llms.txt検証・AIクローラー差分チェックを組み込み、**再現性のあるCIゲート**として機能する製品が急増している。

本稿では、以下の3軸の交差点を整理する：
1. **AEO（Agentic Engine Optimization）** — Addy Osmani（Google Cloud AI Director）提唱の5層スタック
2. **SEO/GEO統合** — 従来SEOの基礎がAI検索でも依然として最重要であるというGoogle公式見解
3. **UI Automation × Reproducibility** — SEO/GEO監査をCIに組み込むツール群と再現性設計パターン

## 出典

| 出典 | 内容 |
|------|------|
| Addy Osmani「Agentic Engine Optimization」(2026-04) | AEO 5層スタック：robots.txt → llms.txt → skill.md → content formatting → token surfacing |
| Google Search Central「Generative AI search and SEO」 | 「AEO/GEOは単なるSEOの新しいラベル」、基本が最重要 |
| Gribble (github.com/gribble-dev/gribble) | AI駆動サイト品質監査＋gate mode（決定論的チェック）＋review mode（AI探索） |
| Rolepod-UIProof (github.com/nuttaruj/rolepod-uiproof) | MCPサーバー + 33ツール：UI検証、Visual Diff、axe-core、**SEO on-page監査** |
| llms-txt-check (portdeveloper/llms-txt-check) | llms.txt の配信層検証 CLI：CI対応、exit code で合否 |
| agentmarkup/audit (@agentmarkup/audit) | 複数AIクローラーでの取得結果をdiffしCIゲート化 |
| Yaniv Goldenberg「SEO-GEO Skill Pack」 | 100点AI Search Readinessルーブリック＋61サイト公開ベンチマーク＋月次GHAスナップショット |
| Fixter「How we built our docs for AI agents」 | Vitestでllms.txtをビルドアーティファクトとして自動テスト |
| John Mueller（Google）on vibe-coded sites | AIビルドサイトはSEO基礎（canonical/sitemap/robots.txt）が欠落しがち |
| Ahrefs「llms.txt usage study」(2026-05) | 97%のllms.txtが**リクエスト0件**、Googleはllms.txtを使用しない |

## 発見

### 1. AEO（Agentic Engine Optimization）— 新しい最適化軸

Addy Osmani（Google Cloud AI Director）が2026年4月に提唱したAEOは、**人間ではなくAIコーディングエージェント向けに技術文書を構造化する**実践：

**5層スタック：**
1. **Access Control** — `robots.txt`で意図しないAIクローラーブロックを監査。将来的に `agent-permissions.json`
2. **Discovery** — `llms.txt`（フラットMarkdownサイトマップ、<5Kトークン維持）
3. **Capability Signaling** — `skill.md`でプロダクトの機能を宣言的に記述
4. **Content Formatting** — Markdown配信、一貫した見出し階層、最初の500トークンに重要情報を集中
5. **Token Surfacing** — トークン数をメタタグまたはHTTPヘッダーで公開

**トークン目標：**
- クイックスタート: < 15Kトークン
- APIリファレンス: < 25Kトークン
- 概念ガイド: < 20Kトークン
（エージェントのコンテキストウィンドウは100K〜200Kが一般的）

**`AGENTS.md`** は `README.md` と並ぶリポジトリのエントリポイントとして標準化が進行中（Cisco DevNetがGitHubテンプレートに採用）。

### 2. SEO基礎は依然として最重要

Google公式（Search Central）の見解：
- **「AEO」「GEO」は従来SEOの新しいラベル**に過ぎない
- AI検索（AI Mode, Perplexity, ChatGPT browsing）はRAGでGoogleのコアランキングシステムを利用
- HTML構造、独自性のあるコンテンツ、正確な情報が引き続き最重要

John Mueller の指摘：
- **vibe-codedサイト**（AIが生成したサイト）はSEO基礎（canonical, sitemap, robots.txt）が欠落しがち
- AIに「SEOを追加して」と指示しても曖昧な結果にしかならない
- レンダリング方式（SSG/SSR vs CSR）を早期に決定すべき

### 3. UI Automation + SEO監査の融合（Reproducibility）

2026年の重要なトレンドは、**UI自動化フレームワークがSEO監査を第一級機能として組み込んだ**こと：

| ツール | 決定論的部分 | AI探索的部分 | SEO機能 |
|--------|------------|------------|---------|
| **Gribble** | gate mode（diff baseline） | review mode（AI探索） | リンク切れ・SEO・a11y・パフォーマンス |
| **Rolepod-UIProof** | deterministic mode, replay bundles | MCP経由AI駆動 | title, meta, h1, canonical, OG, JSON-LD, hreflang, favicon |
| **WebMobAI** | self-healing selectors (86.7%復旧) | AIテスト生成 | SEO監査＋リンク切れクロール |
| **agentmarkup/audit** | 複数クローラー差分のCIゲート | — | robots.txt, llms.txt, JSON-LD, sitemap |
| **llms-txt-check** | exit code 0/1のCIチェック | — | llms.txt配信層検証（404, リダイレクト, 0バイト） |

**再現性の設計パターン：**
- 決定論的チェック（gate/blocking）とAI探索（non-blocking）を分離
- ベースラインとのdiffで回帰を検出
- MCP（Model Context Protocol）をLLMとブラウザ自動化の接続パターンとして統一
- LLMはテスト生成とトリアージに使い、**決定論的アサーションはマージをゲート**する

### 4. llms.txt の実態とCI検証

Ahrefsの2026年5月調査（1,885ページ）：
- **97%のllms.txtがリクエスト0件**（実質的に使われていない）
- Googleはllms.txtを**使用しない**（Chrome Lighthouseは監査するが）
- ファイルが存在すること自体はランキング要因ではない

一方、llms-txt-checkの実測（2026年8月）：
- Drizzle ORM: 71件のデッドURL（全体の16%）
- Cursor: ドキュメントがマーケティングページにリダイレクト
- LiteLLM: デッドリンクあり

→ **llms.txtは「置けば終わり」ではなく、CIで配信層を継続検証する必要がある**。

### 5. 再現性スコアリングの標準化

Yaniv Goldenberg の SEO-GEO Skill Pack：
- **100点AI Search Readinessルーブリック**（Technical, On-Page, Schema, GEO, AEO, E-E-A-T）
- 61サイトの公開ベンチマーク
- 月次GitHub Actionでスナップショットをコミット → **スコアが再現可能**
- DoddleHQ の `dseo`（決定論的Python fetcher + Markdown narration）も同様のアプローチ

## オージャストへの示唆

### 現状の課題

1. **AIコーディングサイトのSEO**: オージャストがAIビルドサイトを持つ場合、vibe-coded特有のSEO欠落（canonical, sitemap, レンダリング方式）の自動監査が必要
2. **llms.txtの継続検証**: 現在llms.txtが存在しても、配信層の健全性をCIで確認していない
3. **AIクローラー対応**: GPTBot, ClaudeBot, PerplexityBot ごとに取得結果が異なる場合の監視がない
4. **再現性のあるSEO監査**: 現状のSEO監査は手動またはプロンプト依存で、決定論的なCIゲートがない

### 適用案

#### 案A: review-seo SKILL.md に AEO フェーズを追加

現在の10フェーズのSKILL.mdに、AEO監査を第5.5フェーズとして追加：
- `llms.txt` / `llms-full.txt` の存在・内容・トークン数
- `AGENTS.md` の有無
- `skill.md` による能力宣言
- 最初の500トークンへの重要情報集中度
- トークン数目標（<15K/<25K/<20K）の充足状況

#### 案B: CIゲートとしてのSEO自動監査導入

- Gribble の gate mode に相当する決定論的SEOチェックをCIに追加
- `llms-txt-check` 相当のllms.txt配信検証
- `agentmarkup/audit` 相当のマルチクローラー差分監視
- ベースライン（main）とのSEOスコアdiffで回帰を検出

#### 案C: 再現性スコアリングの導入

- SEO-GEO Skill Pack 形式のルーブリックスコアリングを週次GHAで実行
- スコアの履歴をコミットし、トレンドを可視化
- 閾値を下回ったら自動通知

### 定量目標

| 指標 | 現状 | 目標 | 手段 |
|------|------|------|------|
| llms.txt配信健全性 | 未確認 | CI通過率100% | llms-txt-check + GHA |
| AIクローラー差分 | 未監視 | 差異あれば警告 | agentmarkup/audit相当 |
| SEOスコア再現性 | プロンプト依存 | 決定論的スコア+履歴 | ルーブリック+GHA月次 |
| AEO 5層充足率 | 未評価 | 3/5以上 | review-seo AEO拡張 |

## 関連資産

| 資産 | 関係 |
|------|------|
| `docs/X-0019-ai-seo-agent-runbook.md` | AI SEOエージェントのランク改善実績（本稿は監査の自動化・再現性が焦点） |
| `docs/X-0052-ai-crawler-optimize-guide.md` | AIクローラー最適化ガイド（本稿はCIゲートとしての検証が焦点） |
| `docs/ai-news-x0090-grok-bot-6-body-content-workflow.md` | AIクローラー別コンテンツ最適化 |
| `docs/ai-news-x0032-ai-seo-agent.md` | AI SEOエージェント設計 |
| `docs/ai-news-x0020-five-seo-experiments.md` | 5つのSEO実験（本稿は再現性のある測定が焦点） |

## 残TODO

- [ ] オージャストサイトのllms.txt配信層を `llms-txt-check` で検証
- [ ] review-seo SKILL.md に AEO フェーズを追加する設計
- [ ] agentmarkup/audit でマルチクローラー差分を計測
- [ ] SEO-GEO Skill Pack 形式のルーブリックをオージャスト用にカスタマイズ

## 参考

- [Agentic Engine Optimization (Addy Osmani, 2026-04)](https://addyosmani.com/blog/agentic-engine-optimization/)
- [addyosmani/agentic-seo (GitHub)](https://github.com/addyosmani/agentic-seo)
- [Gribble: AI website quality audit](https://github.com/gribble-dev/gribble)
- [Rolepod-UIProof: MCP browser driver](https://github.com/nuttaruj/rolepod-uiproof)
- [llms-txt-check: CLI llms.txt verifier](https://github.com/portdeveloper/llms-txt-check)
- [agentmarkup/audit: Multi-crawler diff](https://github.com/agentmarkup/audit)
- [Yaniv Goldenberg: SEO-GEO Skill Pack](https://github.com/yanivgoldenberg/seo-geo-skill)
- [Google Search Central: Generative AI search and SEO](https://developers.google.com/search/blog/2026/04/generative-ai-search-seo)
- [review-seo SKILL.md (Cloud-Officer)](https://github.com/Cloud-Officer/claude-code-plugin-dev/blob/master/skills/review-seo/SKILL.md)
