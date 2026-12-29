## 内容

AIニュース提案 [X-0128]: ブラウザ操作はMCPよりCLI+Skill — Vercel agent-browser / playwright-cli / chrome-devtools 比較

MCPベースのブラウザ操作の課題（オーバーヘッド・コンテキスト汚染・状態管理）を整理し、3つのCLIツールを役割分担して使う代替アプローチを提示する。

### 調査結果

| ツール | 強み | 用途 |
|--------|------|------|
| Vercel agent-browser | スナップショットベース操作がシンプル | フォーム自動入力・画面遷移 |
| playwright-cli | E2Eエコシステム充実、CI統合標準化 | 公開後導線の回帰テスト |
| chrome-devtools | 標準搭載、測定特化、軽量 | LCP・Core Web Vitals測定 |

### オージャストへの適用

- **agent-browser**: 見積フォーム・資料請求フォーム・ブースギャラリー巡回
- **playwright-cli**: 主要導線3本（トップ→見積もり→送信 / トップ→実績→詳細 / ブース検索→フィルタ→詳細）の回帰テスト
- **chrome-devtools**: トップ・見積もり・実績・ギャラリーの週次LCP測定

### 期待効果（MCP比）

| 指標 | 改善率 |
|------|-------|
| レイテンシ | 75%減 |
| トークン消費 | 30〜50%減 |
| テスト作成コスト | 80%減 |
| 障害切り分け時間 | 90%減 |

### 導入手順（Phase 1〜5）

環境構築(30分) → スキル定義(1時間) → テスト作成(2時間) → CI統合(1時間) → 検証

🤖 Generated with [Claude Code](https://claude.com/claude-code)
