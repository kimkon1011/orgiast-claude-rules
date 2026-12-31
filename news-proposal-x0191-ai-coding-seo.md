# AIニュース提案 [X-0191]: AIコーディング / Website SEO / LLM最適化 / UI自動化

> 作成日: 2026-12-31 | 参照元: https://dev.to/mario/making-ai-seo-audits-reproducible-evidence-files-a-scripted-score-and-a-ci-gate-3el5

## 1. 再現性あるAI SEO監査（参照記事）

### 背景：AIエージェントにSEO監査を任せる課題
同じサイトを2回監査させると異なるスコアが出る「再現性の欠如」、重大なインデックス不能問題と「63文字のタイトル」といったスタイル指摘が同列に扱われる問題。

### 解決策：3層分離アーキテクチャ
1. **証拠収集スクリプト**（Node.js 18+、依存ゼロ）— GET/HEADリクエストでサイトを取得、ステータス・リダイレクトチェーン・ヘッダー・robots.txt・sitemap・canonical・JSON-LD・レスポンス本文のSHA-256ハッシュを保存
2. **スコアリングスクリプト** — 同じ証拠ファイルなら常に同じスコア。モデルはスコア計算に一切関与しない
3. **エージェント** — 証拠を読み、説明し、修正案を出す。スコア決定は行わない

### 評価ルーブリック（7カテゴリ）
| カテゴリ | 重み |
|---------|------|
| Technical | 22 |
| Content | 23 |
| On-page | 20 |
| Structured data | 10 |
| Performance | 10 |
| AI-search readiness | 10 |
| Images | 5 |

### CIゲート
GitHub Actionとして動作。fail-on: critical / high / new / worse の4段階。ベースラインとの比較で新たなfindingやスコア低下を検出。`expect`オプションで既知のfindingを許容可能。

### 偽陽性対応
レート制限・プラットフォーム誤検出・URL正規化漏れ・JSON-LD参照解決など、実サイトでの発見を基に継続改善。`verdict`コマンドで人手判定を記録し、判定が10件集まると実測値ベースの倍率に自動切替。

---

## 2. AIコーディング最新動向

### Chrome Modern Web Guidance 1.0（Google / 2025年）
コーディングAIエージェントにWebプラットフォームの専門知識を組み込むスキル群。アクセシビリティ・UX・パフォーマンス・セキュリティのベストプラクティスをエージェントに注入。Firefox・Edgeも参加するクロスブラウザ対応。
→ https://developer.chrome.com/blog/modern-web-guidance-v1?hl=ja

### Claude Codeでコーポレートサイト構築（homula事例 / 2026年）
非エンジニアの代表がClaude Codeでサイト構築。GEO（Generative Engine Optimization）定義文の設計がAI検索からのインバウンド増加に直結。デザインシステムの明文化・JSON-LDスキーマ・パフォーマンス最適化が成功の鍵。
→ https://www.homula.jp/blog/ai-coding-corporate-site-build-record

---

## 3. AIエージェント対応Webサイト（AEO/GEO）

### Chrome「エージェント対応ウェブサイト」ツールキット（2026年6月）
Lighthouseに「Agentic Browsing」監査カテゴリが新設。アクセシビリティツリー・レイアウト安定性（CLS）・WebMCP統合をチェックし、AIエージェントが正しく操作できるサイトか評価。
→ https://developer.chrome.google.cn/blog/agent-ready-toolkit?hl=ja

### Build agent-friendly websites（web.dev）
AIエージェントがWebサイトを「スクリーンショット・HTML・アクセシビリティツリー」の3方法で認識する仕組みを解説。セマンティックHTML・安定レイアウト・WebMCPツール定義が重要。
→ https://web.dev/articles/ai-agent-site-ux

### Pomerado — 自然言語でWebサイト→MCPサーバー変換（2026年12月）
APIのないWebサイトを自然言語指示だけでAIエージェント向けのMCPサーバーに自動変換するOSSツール。Playwrightで操作を録画→コード生成、ランタイムはAI不要で安定動作。
→ https://gigazine.net/news/20261226-pomerado/

---

## 4. 当社への示唆

### SEO監査の自動化
- 再現性のあるSEO監査スクリプトを導入し、サイト更新時のSEO劣化をCIゲートで自動検出
- AIエージェントは「スコア計算」ではなく「証拠解釈と修正提案」に特化

### AIエージェント対応サイト設計
- セマンティックHTML・安定レイアウト・構造化データ（JSON-LD）の徹底
- GEO（Generative Engine Optimization）定義文の設計 → LLMに引用されやすく
- Lighthouse Agentic Browsing監査への対応を指標化

### MCP経由のUI自動化
- APIのない既存業務サイトをPomerado型ツールでMCPサーバー化 → AIエージェントが直接操作可能に

---

## 参考URL一覧

| 記事 | URL |
|------|-----|
| 再現性あるAI SEO監査（元記事） | https://dev.to/mario/making-ai-seo-audits-reproducible-evidence-files-a-scripted-score-and-a-ci-gate-3el5 |
| Chrome Modern Web Guidance | https://developer.chrome.com/blog/modern-web-guidance-v1?hl=ja |
| Chrome Agent-Ready Toolkit | https://developer.chrome.google.cn/blog/agent-ready-toolkit?hl=ja |
| Build agent-friendly websites | https://web.dev/articles/ai-agent-site-ux |
| Pomerado（MCP変換） | https://gigazine.net/news/20261226-pomerado/ |
| Claude Codeでサイト構築（homula） | https://www.homula.jp/blog/ai-coding-corporate-site-build-record |
