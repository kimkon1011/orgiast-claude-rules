# 連携アーキテクチャ

## 全体構成

6ツールを以下のように接続する：

```
[Grok] → リサーチ・市場分析
    ↓ (レポート出力)
[v0] → UIプロトタイプ作成
    ↓ (コンポーネント出力)
[Cursor] → コード生成・編集
    ↓ (Git Push)
[GitHub] → バージョン管理・CI/CD
    ↓ (Webhook)
[n8n] → 自動化ハブ
    ├── [Supabase] → データベース・認証・ストレージ
    ├── [Oxylabs MCP] → ライブウェブデータ収集
    ├── [Slack/Gmail] → 通知・連絡
    └── [サイト更新] → 自動デプロイ
```

## 各接続ポイント

### Grok → Cursor（調査結果の連携）
Grokで収集した市場調査・競合分析の結果をMarkdownレポートとして出力し、Cursorのプロジェクトコンテキストに取り込む。Cursorはこのレポートを踏まえて実装方針を決定する。

### v0 → Cursor（UIコンポーネントの連携）
v0で生成したReactコンポーネントをエクスポートし、Cursorのプロジェクトに直接インポート。v0の出力は標準的なReact/Next.jsコードなので、そのまま実装に使える。

### Cursor → GitHub（コード管理）
Cursorで生成・編集したコードをGitHubにプッシュ。GitHub Actionsで自動テスト・Lintを実行し、品質を確保する。

### GitHub → n8n（自動化トリガー）
GitHubへのプッシュをWebhookでn8nに通知。n8nがデプロイ・通知・データ更新を自動実行する。

### n8n ↔ Supabase（データ基盤）
n8nからSupabaseのPostgreSQLに直接アクセス。案件情報・顧客データ・サイトコンテンツを一元管理する。

### n8n ↔ Oxylabs MCP（データ収集）
n8nからOxylabs MCPを呼び出し、競合サイトのデータ収集・価格監視を定期実行。収集したデータはSupabaseに保存される。

## MCPによる標準化

MCP（Model Context Protocol）はツール間通信の標準プロトコルとして機能する：

- **Cursor** はMCPサーバーとして外部ツールと通信
- **Oxylabs** はMCP対応APIを提供
- **n8n** はMCPクライアントとして各ツールを呼び出し

これにより、各ツールの独自APIをラップすることなく、統一されたインターフェースで連携できる。
