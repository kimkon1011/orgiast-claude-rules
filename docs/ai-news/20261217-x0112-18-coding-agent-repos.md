# X-0112: AIコーディングエージェント用18リポジトリ — 統合ワークフロー調査

> **観測日**: 2026-12-17
> **目的**: CC Switch、PAL MCP、Chrome MCP、UI-TARS Desktop、Nanobrowser、drawDB、Puck、tweakcn などの投稿記載リポジトリを調査し、エージェントに統合して browse・design・create・ship 可能にするワークフローを構築する

---

## 1. 調査サマリ

18のAIコーディングエージェント関連リポジトリを調査。カテゴリ別に以下の構成:

| カテゴリ | ツール数 | 代表例 |
|---------|:-------:|--------|
| プロバイダ管理/切り替え | 2 | CC Switch, PAL MCP |
| ブラウザ自動化 | 5 | Chrome MCP, Nanobrowser, Browser Use, Stagehand, Playwright MCP |
| デスクトップUI操作 | 2 | UI-TARS Desktop, agent-desktop (Vercel) |
| ビジュアルエディタ/CMS | 3 | Puck, Onlook, OpenUI |
| UIテーマ/コンポーネント | 2 | tweakcn, shadcn/ui MCP |
| データベース図 | 1 | drawDB |
| エディタエージェント | 3 | Cline, Continue, Kilo Code |

---

## 2. 各リポジトリ詳細

### 2.1 プロバイダ管理

#### CC Switch ⭐ 161,846
- **URL**: https://github.com/farion1231/cc-switch
- **種別**: デスクトップアプリ (Tauri 2)
- **機能**: 19のAIコーディングツール（Claude Code, Codex, Gemini CLI, Grok Build, OpenCode, MiniMax Code 等）のAPIプロバイダ切替・MCP・Skills・プロンプトを一元管理
- **ライセンス**: MIT
- **オージャスト適用**: 複数のAIモデルを使い分けてブース提案・見積生成のコスト最適化

#### PAL MCP (旧 Zen MCP) ⭐ 11,918
- **URL**: https://github.com/BeehiveInnovations/pal-mcp-server
- **種別**: MCP サーバー
- **機能**: Claude Code, Gemini CLI, Codex CLI 等が複数AIモデルを単一ワークフロー内で協調動作させる。CLI-to-CLI Bridge (`clink`) でサブエージェント生成
- **ライセンス**: Apache 2.0
- **オージャスト適用**: 見積→設計→施工手順のマルチモデルパイプライン構築

### 2.2 ブラウザ自動化

#### Chrome DevTools MCP ⭐ 63,796
- **URL**: https://github.com/ChromeDevTools/chrome-devtools-mcp
- **種別**: MCP サーバー
- **機能**: AIエージェントがChromeブラウザをDevTools Protocol経由で制御・検証
- **ライセンス**: BSD 3-Clause
- **オージャスト適用**: サイト検証・スクリーンショット取得・テスト自動化

#### Nanobrowser ⭐ 14,580
- **URL**: https://github.com/nanobrowser/nanobrowser
- **種別**: Chrome拡張
- **機能**: サイドパネルで動作するAIエージェント。マルチタブ管理、Ask/Autoモード、クラウド＆ローカルモデル対応
- **ライセンス**: Apache 2.0
- **オージャスト適用**: 展示会情報収集・競合調査の自動化

#### Browser Use ⭐ 123,600
- **URL**: https://github.com/browser-use/browser-use
- **種別**: Pythonライブラリ
- **機能**: AIエージェントがWebサイトを操作できるようにする。ブラウザ自動化で最もスター数の多いツール
- **ライセンス**: MIT
- **オージャスト適用**: 見積収集・申請手続きの自動ブラウザ操作

#### Stagehand ⭐ 26,300
- **URL**: https://github.com/browserbase/stagehand
- **種別**: SDK
- **機能**: コードと自然言語を組み合わせたブラウザ自動化SDK
- **ライセンス**: MIT

#### Playwright MCP ⭐ 41,100
- **URL**: https://github.com/microsoft/playwright-mcp
- **種別**: MCP サーバー
- **機能**: Playwrightのアクセシビリティスナップショット経由のブラウザ自動化
- **ライセンス**: Apache 2.0

### 2.3 デスクトップUI操作

#### UI-TARS Desktop ⭐ 39,604
- **URL**: https://github.com/bytedance/UI-TARS-desktop
- **種別**: デスクトップアプリ
- **機能**: マルチモーダルAIエージェントスタック、MCP統合、ローカル/リモートのブラウザ操作
- **ステータス**: Archived（2025-01作成）
- **ライセンス**: Apache 2.0
- **オージャスト適用**: デスクトップ上の設計ツール自動操作（参考程度、アーカイブ済み）

#### agent-desktop (Vercel Labs)
- **種別**: CLI
- **機能**: ネイティブデスクトップアプリケーションの検査・自動化CLI
- **備考**: Vercel Labs 実験的プロジェクト

### 2.4 ビジュアルエディタ/CMS

#### Puck ⭐ 推定 15,000+
- **URL**: https://github.com/puckeditor/puck
- **種別**: ReactヘッドレスCMS / ビジュアルエディタ
- **機能**: AIエージェント (`ai.generate()`) でページ生成・編集。最大50イテレーションの品質改善。ストリーミング対応。Assembly Mode（既存コンポーネントから生成）・Design Mode（新コンポーネント作成）
- **ライセンス**: MIT
- **オージャスト適用**: 展示会ブースサイトのUIをビジュアルエディタで構築・AI生成

#### Onlook ⭐ 28,300
- **URL**: https://github.com/onlook-dev/onlook
- **種別**: ビジュアルエディタ
- **機能**: Reactアプリをビジュアル編集 → ソースコードに直接反映。Bolt.new / Lovable / V0 のオープンソース代替
- **ライセンス**: Apache 2.0
- **オージャスト適用**: ランディングページのビジュアル編集とコード生成

#### OpenUI ⭐ 22,600
- **URL**: https://github.com/wandb/openui
- **種別**: UI生成ツール
- **機能**: 説明文からUIコンポーネントを自動生成
- **ライセンス**: Apache 2.0

### 2.5 UIテーマ/コンポーネント

#### tweakcn ⭐ 9,800+
- **URL**: https://github.com/jnsahaj/tweakcn
- **種別**: ビジュアルテーマエディタ
- **機能**: shadcn/ui + Tailwind CSS のテーマをビジュアル編集。AIテーマ生成（画像/プロンプトから配色抽出）、tri-agent設計（Planner/Executor/Verifier）搭載
- **ライセンス**: MIT
- **オージャスト適用**: ブース提案サイトのUIテーマをAI生成・カスタマイズ。Claude Code + shadcn/ui MCP と連携

#### shadcn/ui MCP
- **種別**: MCP サーバー
- **機能**: shadcn/ui コンポーネントをCLIから自動取得。2026年8月に公式MCP対応
- **オージャスト適用**: Claude Codeから直接UIコンポーネントを調達

### 2.6 データベース図

#### drawDB ⭐ 40,500
- **URL**: https://github.com/drawdb-io/drawdb
- **種別**: Webアプリ
- **機能**: ブラウザ上で動作するデータベースER図エディタ・SQL生成。ブラウザ内IndexedDB保存
- **ライセンス**: AGPL 3.0
- **オージャスト適用**: 顧客管理DBのスキーマ設計・見積システムのデータモデル図作成

### 2.7 エディタエージェント

#### Cline ⭐ 72,200
- **URL**: https://github.com/cline/cline
- **種別**: VS Code拡張
- **機能**: 自律型コーディングエージェント
- **ライセンス**: Apache 2.0

#### Continue ⭐ 36,700
- **URL**: https://github.com/continuedev/continue
- **種別**: IDE拡張 + CI
- **機能**: IDEとCIのためのオープンソースAIエージェント
- **ライセンス**: Apache 2.0

#### Kilo Code ⭐ 28,300
- **URL**: https://github.com/kilocode/kilocode
- **種別**: VS Code / JetBrains拡張
- **機能**: オープンソースエージェント拡張
- **ライセンス**: MIT

---

## 3. オージャスト統合ワークフロー案

### 展示会ブースサイト構築パイプライン

```
browse ─→ design ──→ create ──→ ship
  │          │          │          │
  ↓          ↓          ↓          ↓
Nanobrowser  Puck      tweakcn    Chrome MCP
Browser Use  Onlook    shadcn/ui  Playwright MCP
              OpenUI    Cline
```

**実装例:**

| フェーズ | ツール | 作業内容 |
|---------|-------|---------|
| **1. 情報収集** | Nanobrowser + Browser Use | 競合サイト・展示会情報を自動収集 |
| **2. デザイン** | Puck + Onlook | ブース紹介LPのビジュアル編集・AI生成 |
| **3. 実装** | tweakcn + shadcn/ui MCP + Cline | テーマ設定・コンポーネント実装 |
| **4. 検証** | Chrome MCP + Playwright MCP | ブラウザテスト・スクリーンショット検証 |
| **5. 統合管理** | CC Switch + PAL MCP | 全モデル・ツールの一元管理・切り替え |

### 推奨初期導入

| 優先度 | ツール | 理由 |
|:-----:|-------|------|
| ★★★ | **tweakcn + shadcn/ui MCP** | Claude Code との連携が容易、テーマ生成で即効性 |
| ★★★ | **CC Switch** | 複数AIモデルの一元管理でコスト最適化 |
| ★★ | **Puck** | ヘッドレスCMSとしてAI生成ページに最適 |
| ★★ | **Browser Use** | 競合調査・情報収集の自動化 |
| ★ | **drawDB** | 顧客管理・見積DBの設計補助 |

---

## 参考リンク
- [CC Switch](https://github.com/farion1231/cc-switch) / [公式サイト](https://ccswitch.io/ja/)
- [PAL MCP](https://github.com/BeehiveInnovations/pal-mcp-server)
- [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp)
- [Nanobrowser](https://github.com/nanobrowser/nanobrowser) / [公式サイト](https://nanobrowser.ai)
- [Browser Use](https://github.com/browser-use/browser-use)
- [UI-TARS Desktop](https://github.com/bytedance/UI-TARS-desktop)
- [Puck](https://github.com/puckeditor/puck)
- [tweakcn](https://github.com/jnsahaj/tweakcn)
- [drawDB](https://github.com/drawdb-io/drawdb)
- [Onlook](https://github.com/onlook-dev/onlook)
- [awesome-vibe-coding-tools](https://github.com/jiji262/awesome-vibe-coding-tools)
- [ai-tools-index](https://github.com/ergonlabs-io/ai-tools-index)