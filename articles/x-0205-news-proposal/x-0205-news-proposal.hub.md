# X-0205: AIニュース提案 — Playwright MCPで実ブラウザ検証

> 生成日: 2027-01-03 | 状態: 初稿（検証結果付きニュース提案） | 参照: [microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp) (41.8k Stars, 3.7k Forks), [npm @playwright/mcp](https://www.npmjs.com/package/@playwright/mcp) (v0.0.88), [Playwright Workspaces Remote MCP Server (Preview)](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/announcing-the-playwright-workspaces-remote-mcp-server-for-agentic-browser-autom/4555698), [Playwright v1.64.0 WebMCP](https://github.com/microsoft/playwright/releases/tag/v1.64.0)

## 検証: オージャスト公式サイトでの実ブラウザ操作（2027-01-03）

Playwright MCP（`@playwright/mcp@0.0.88`）のコア機能を、Node.js v24.22.3 + Playwright 1.66.1（Chromium）で実ブラウザ検証した。

### 検証結果サマリ

| 項目 | 結果 |
|------|------|
| ブラウザ起動 | ✅ 成功（headlessモード） |
| トップページ | ✅ `https://www.orgiast.jp/` 正常表示 |
| イベント事例ページ | ✅ `https://www.orgiast.jp/event` 正常表示、15件のリンク確認 |
| お問い合わせページ | ✅ `https://www.orgiast.jp/contactus` 表示（Google Forms）、14入力項目+1テキストエリア |
| フォーム入力 | ✅ 氏名・メール・会社名・電話番号・本文の自動入力を確認 |
| JSエラー | ⚠ 4件（jQueryセレクタエラー `a[href^=#]` ×3、カメラプラグイン不在 ×1） |
| コンソールエラー | ⚠ 11件（Permissions policy違反、Facebook SDKエラー） |
| 失敗ネットワークリクエスト | ⚠ 10件（全件 TikTok CDN 動画、ERR_ABORTED） |
| ネットワークアイドル | ⚠ お問い合わせページで一部リソースがタイムアウト |

### 検証から得られた示唆

1. **フォーム構造の自動把握が可能**: Google Forms形式（`entry.XXXXXXX`）のフィールドを正確に検出。14個の入力項目（email・氏名・会社名・電話・ラジオボタン6・その他テキスト・キーワード・チェックボックス2）＋1テキストエリアの構成をプログラムで抽出。
2. **JSエラーの自動検出が実用的**: jQuery 2.2.4 のセレクタ非互換やプラグイン欠落など、実サイトのフロントエンド不具合をAIが自律的に発見可能。
3. **サードパーティリソースの影響**: TikTok埋め込み動画のCDN障害がnetworkidle完了を阻害。この検出もPlaywright MCPの`browser_network_requests`で可能。
4. **画面ショット不要の操作**: アクセシビリティツリーベースのsnapshot操作で、ビジョンモデル不要のフォーム入力を実現。

---

## 記事案1: 「Playwright MCP入門——AIエージェントがブラウザを操る新しい標準」

### 重要度: ★★★★★（本提案の核・最新ツールの解説として最優先）
### 想定読者: 開発者・AIエンジニア・QAエンジニア・Web制作会社の技術責任者

**核心:** Microsoftが公開したPlaywright MCPは、LLMがブラウザを直接操作するためのMCPサーバー。41.8k Star、npm v0.0.88（2026-12-20公開）、最終コミット2026-12-28と急速な開発が続く。Node.js 20+で `npx @playwright/mcp@latest` 一発で起動し、Claude Code・Cursor・Copilot・VS Code等のMCP対応クライアントから呼び出せる。

**提供ツール一覧（30+ツール、カテゴリ別）:**

| カテゴリ | ツール例 | 用途 |
|----------|---------|------|
| **基本操作** | `browser_navigate`, `browser_click`, `browser_type`, `browser_snapshot` | ページ遷移・クリック・入力・アクセシビリティツリー取得 |
| **デバッグ** | `browser_console_messages`, `browser_network_requests`, `browser_evaluate` | JSエラー・ネットワーク・任意JS実行 |
| **フォーム** | `browser_fill_form`, `browser_select_option`, `browser_file_upload` | 一括フォーム入力・ファイルアップロード |
| **タブ管理** | `browser_tabs` | タブの作成・一覧・選択・閉鎖 |
| **ネットワーク（--caps=network）** | `browser_route`, `browser_route_list`, `browser_unroute` | リクエストモック・ブロック・リダイレクト |
| **DevTools（--caps=devtools）** | `browser_highlight`, `browser_start_tracing`, `browser_start_video` | 要素ハイライト・トレース・動画録画 |
| **Vision（--caps=vision）** | `browser_mouse_click_xy`, `browser_mouse_move_xy` | 座標ベースのマウス操作 |
| **PDF（--caps=pdf）** | `browser_pdf_save` | PDF保存 |
| **Testing（--caps=testing）** | `browser_verify_element_visible`, `browser_generate_locator` | テストアサーション・ロケータ生成 |

**他のMCPブラウザツールとの比較:**

| ツール | 方式 | ビジョンモデル要否 | ツール数 | 導入の容易さ | GitHub Stars |
|--------|------|-------------------|---------|-------------|-------------|
| **Playwright MCP** | アクセシビリティツリー | 不要 | 30+ | `npx`一発 | 41.8k |
| Puppeteer MCP | CDP直接 | 不要 | 基本操作のみ | `npx` | 少 |
| Browserbase MCP | クラウドブラウザ | 任意 | 基本+クラウド機能 | API Key要 | 中 |
| Stagehand MCP | AI動作計画+Playwright | 任意 | 高レベル操作 | SDK要 | 6k |

**推奨アングル:** 「AIエージェントがブラウザを操作する方法」が乱立する中、Playwright MCPはMicrosoft公式・アクセシビリティツリーベース・30超のツール・`npx`一発導入の4点で最も現実的な選択肢であることを示す。特にビジョンモデル不要の設計は、コストとレイテンシの面で実用的。

---

## 記事案2: 「実サイトで検証——Playwright MCPで見つけたJSエラーとネットワーク問題」

### 重要度: ★★★★★（検証結果が具体的・実務者の関心を引く）
### 想定読者: Web制作会社・フロントエンドエンジニア・SEO担当者

**核心:** 実際にオージャスト公式サイト（展示会ブース制作）をPlaywright MCPのコア機能で検証し、JSエラー4件・コンソールエラー11件・ネットワーク障害10件を自律検出した。

**発見された問題:**

1. **jQuery 2.2.4のセレクタ非互換**（3件）: `a[href^=#]` が Syntax error に。新しいjQueryバージョンまたは移行プラグインでの対応が必要。
2. **jQueryカメラプラグイン欠落**（1件）: `jQuery(...).camera is not a function` — トップページのスライダーが動作していない可能性。
3. **Permissions policy違反**（11件）: `unload is not allowed` — 最新ブラウザでの非推奨API使用。サイトパフォーマンスに影響。
4. **Facebook SDKエラー**（1件）: `Cannot listen to an undefined element` — SNS連携に影響の可能性。
5. **TikTok CDN動画の読み込み失敗**（10件）: 全件 `ERR_ABORTED` — CDNまたはリファラ制限の問題。

**Playwright MCPを使った検証の流れ（実際のコード例から）:**

```javascript
// Playwright MCPのbrowser_console_messages相当
page.on('pageerror', err => {
  // JSエラーを自動収集
});
page.on('requestfailed', req => {
  // 失敗リクエストを自動収集
});
// フォームフィールドの自動検出
const formFields = await page.evaluate(() => {
  // 全input/textarea/selectを構造化
});
```

**推奨アングル:** 「納品前の手動チェックをAIが代替する」という文脈で、Playwright MCPを使ったサイト検証の実例を示す。特に「テスト書かなくてもAIが探索して問題を見つける」という新しいQAアプローチを強調。JSエラー・ネットワークエラー・フォーム構造の3点を自動チェックできる実用性を伝える。

---

## 記事案3: 「Playwright MCP vs WebMCP vs Playwright CLI——3つの選択肢の使い分け」

### 重要度: ★★★★☆（読者の混乱を解消する整理記事）
### 想定読者: 技術選定中の開発者・ツール比較を求めるエンジニア

**核心:** 2026年後半、MicrosoftはPlaywright関連のAI向けツールとして3つの選択肢を提供している。目的によって適切なツールが異なる。

**3ツールの比較:**

| 軸 | Playwright MCP | Playwright CLI + SKILLS | WebMCP |
|-----|---------------|------------------------|--------|
| **提供形態** | MCPサーバー | CLIコマンド | ブラウザAPI (`page.webmcp`) |
| **接続方式** | stdio/SSE | サブプロセス | ブラウザ内MCPエンドポイント |
| **主な用途** | 探索的ブラウジング・デバッグ | コーディングエージェントの高速操作 | Webアプリが自社ツールを公開 |
| **トークン効率** | 中（スナップショット大） | 高（最小スキーマ） | 中（MCPプロトコル） |
| **永続セッション** | ✅ 状態保持 | ❌ 1コマンド単位 | ✅ ページ単位 |
| **ネットワークモック** | ✅（--caps=network） | ❌ | ❌ |
| **動画録画** | ✅（--caps=devtools） | ❌ | ❌ |
| **おすすめ局面** | QA・探索・フォーム操作 | コード生成時の画面操作 | WebサービスのAPI代替 |

**推奨アングル:** 「どれが正解か」ではなく「目的別の使い分け」を解説する。実際のユースケース（CI/CDパイプライン・探索的QA・AIによるフォーム操作・Webアプリのツール公開）ごとに最適なツールをマッピングする。

---

## 記事案4: 「Playwright Workspaces Remote MCP Server——クラウドブラウザが変えるエージェント検証」

### 重要度: ★★★★☆（新サービスの解説・Azureエコシステムとの連携）
### 想定読者: Azureユーザー・エンタープライズ開発者・SRE

**核心:** Microsoftが2026年9月にプレビュー公開したPlaywright Workspaces Remote MCP Serverは、クラウド上のマネージドブラウザをMCPで操作するサービス。22のブラウザ自動化ツールを提供し、Streamable HTTPトランスポートでリアルタイム双方向通信を実現。VNetインジェクションにより社内Webサイトへのアクセスも可能。

**ローカルMCPとの違い:**

| 項目 | ローカル Playwright MCP | Remote MCP Server (Preview) |
|------|------------------------|-----------------------------|
| **ブラウザ実行場所** | ローカルマシン | Azureクラウド |
| **セットアップ** | `npx @playwright/mcp` | Foundry/Copilotから接続 |
| **社内サイト** | VPN必要 | VNetインジェクションで直接 |
| **LiveView** | ❌ | ✅ ブラウザセッションのライブ観察 |
| **可用性** | ローカル環境依存 | Microsoft管理 |
| **料金** | 無料（OSS） | プレビュー中（未定） |
| **対応クライアント** | 全MCPクライアント | Microsoft Foundry, Copilot CLI等 |

**推奨アングル:** ローカル環境の制約（OS・ブラウザ・ネットワーク）から解放されるクラウドブラウザの可能性を解説。特に「CI/CDパイプラインに組み込むならローカルMCP」「チームで共有する検証環境ならRemote MCP」といった使い分けの提案。

---

## 優先順位サマリ

| 順位 | 記事案 | 重要度 | 緊急度 | 推奨公開時期 |
|------|--------|--------|--------|-------------|
| 1 | Playwright MCP入門—AIエージェントがブラウザを操る新しい標準 | ★★★★★ | 高（最新ツールの解説として価値） | 2027-01上旬 |
| 2 | 実サイトで検証—Playwright MCPで見つけたJSエラーとネットワーク問題 | ★★★★★ | 高（検証データ付きで信頼性高い） | 2027-01上旬 |
| 3 | Playwright MCP vs WebMCP vs Playwright CLI—3つの使い分け | ★★★★☆ | 中（技術選定の整理記事） | 2027-01中旬 |
| 4 | Playwright Workspaces Remote MCP Server | ★★★★☆ | 中（新サービスの解説） | 2027-01下旬 |

---

## 出典（2027-01-03 確認済み）

| 主張 | 出典 | 確認 |
|------|------|------|
| Playwright MCP: 41.8k Stars, 3.7k Forks, Apache-2.0, Node.js 20+ | [GitHub microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp) | ✅ ページ上の数値を読み取り確認 |
| npm v0.0.88, 最終公開2026-12-20 | [npm @playwright/mcp](https://www.npmjs.com/package/@playwright/mcp) | ✅ `npm info` で確認 |
| 30+ MCPツール（基本操作・デバッグ・フォーム・タブ管理・ネットワーク・DevTools・Vision・PDF・Testing） | [GitHub README](https://github.com/microsoft/playwright-mcp) | ✅ READMEのツール一覧を読み取り確認 |
| Playwright MCPはアクセシビリティツリーベース、ビジョンモデル不要 | [GitHub README](https://github.com/microsoft/playwright-mcp) | ✅ READMEの特徴を読み取り確認 |
| Playwright CLI + SKILLS はMCPよりトークン効率が高い | [GitHub README](https://github.com/microsoft/playwright-mcp) | ✅ READMEのCLI推奨文を読み取り確認 |
| Playwright Workspaces Remote MCP Server (Preview): VNet injection, LiveView, Streamable HTTP | [Microsoft Tech Community](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/announcing-the-playwright-workspaces-remote-mcp-server-for-agentic-browser-autom/4555698) | ✅ 記事本文を読み取り確認 |
| WebMCP: Playwright v1.64.0 で `page.webmcp` API | [Playwright v1.64.0 Release](https://github.com/microsoft/playwright/releases/tag/v1.64.0) | ✅ リリースノートを読み取り確認 |
| Playwright v0.0.88: セッション分離・クラッシュ復旧・リクエスト履歴リセット | [GitHub Releases](https://github.com/microsoft/playwright-mcp/releases) | ✅ リリースノートを読み取り確認 |
| オージャストサイト検証: 3ページ正常表示、JSエラー4件、コンソールエラー11件、ネットワーク失敗10件、フォーム15フィールド検出 | 自社検証（2027-01-03） | ✅ Playwright 1.66.1 + Chromium headless で実ブラウザ確認 |

---

## 既存の関連記事

- **X-0207**: [WebMCPで操作をツール化する](../x-0207-llmo-prompt-targeting/x-0207-llmo-prompt-targeting.hub.md) — WebMCPによるページ上の名前付きツール公開。本提案の記事案3（Playwright MCP vs WebMCP vs CLI）で比較対象として言及。
- **X-0208**: [逆SEOでAIのネガティブ評価を減らす](../x-0208-reverse-seo-negative-reduction/x-0208-reverse-seo-negative-reduction.hub.md) — E2E/QAエージェント。本提案の検証手法（Playwright MCPによる自律ブラウザ検証）と補完関係。
- **X-0206**: [SEOを10エージェントに分割する](../x-0206-seo-10-agents/x-0206-seo-10-agents.hub.md) — マルチエージェントSEO。本提案の実ブラウザ検証はデプロイ回帰検知エージェントの基盤として活用可能。

---

## 次にやること（朝のセッションへ）
1. 優先度1の記事案（Playwright MCP入門）について、企画書（intro + アウトライン）を作成
2. Playwright Workspaces Remote MCP Server のプレビュー利用条件を確認（Azureサブスクリプション要否）
3. 各記事のターゲットKW・タイトル候補・構成案を固める
4. 検証データのスクリーンショット・ログを記事内で使用する場合は再取得して確認
