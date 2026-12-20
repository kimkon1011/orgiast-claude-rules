# X-0135: 複数AIツール接続の再現ワークフロー — Grok・Cursor・v0・n8n・Supabase・Oxylabs MCP

**AIニュース提案 X-0135**: Grok（リサーチ）・Cursor（コーディング）・v0（UI生成）・n8n（自動化）・Supabase（バックエンド）・Oxylabs MCP（ライブウェブデータ）を接続し、再現可能なマルチAIツールワークフローを構築する。本稿は各ツールの連携手順と、株式会社オージャストでの実践適用プランを定義する。

観測日: 2026-12-21
対象ツール: Grok (xAI), Cursor, v0 (Vercel), n8n, Supabase MCP, Oxylabs MCP (web-api-skills)

---

## 1. 背景と目的

### 1.1 課題

2025〜2026年、AIエージェントツールは爆発的に増加した。各ツールは単体では強力だが、以下の問題がある:

- **ツール間の接続が手動**: Grokでリサーチ → 結果をコピペ → Cursorで実装 → v0でUI → n8nで自動化、と人力で中継
- **再現性の欠如**: 一度構築したフローをドキュメント化せず、次回は一からやり直し
- **MCPエコシステムの未活用**: 各ツールがMCPサーバーを提供しているが、統合されたワークフローとして使われていない

### 1.2 目的

複数AIツールをAPI/MCPで接続し、**ワンクリックまたは1つのトリガーで再現可能なパイプライン**を構築する。具体的な接続パターンをコード付きで定義し、株式会社オージャストの展示会ブース制作業務に適用する。

---

## 2. 各ツールの役割と連携インターフェース

### 2.1 ツールマップ

| ツール | 担当レイヤー | 連携方法 | 主なMCP/API |
|--------|------------|---------|------------|
| **Grok (xAI)** | リサーチ・情報収集 | Web API / Bot | Grok Build (Grok 4.5, 並列サブエージェント) |
| **Cursor** | コーディング・実装 | MCPクライアント | Supabase MCP, Oxylabs MCP, Agent Bridges |
| **v0 (Vercel)** | UI生成・プロトタイプ | REST API (GA: 2026-08) | `POST /api/v0/chat` でプログラム生成 |
| **n8n** | ワークフロー自動化 | Webhook + HTTP Request | 200+ 連携ノード, REST API |
| **Supabase MCP** | バックエンド・DB | MCPサーバー | SQL実行, マイグレーション, Edge Functions |
| **Oxylabs MCP** | ライブウェブデータ | MCPサーバー | 検索, スクレイピング, 企業情報 |

### 2.2 MCP Agent Bridges (オーケストレーション)

GitHub `ddzendreros/mcp-agent-bridges` は、複数AIエージェント間の作業委譲を標準化する:

- **Orchestrator** (Claude Code / Cursor): コードベース理解、タスク分解、レビュー
- **Delegates** (Cursor CLI, Codex, Antigravity CLI): 機械的タスク（コード生成、テスト、ボイラープレート）
- **共通インターフェース**: `prompt`, `cwd`, `model`, `timeout_s` — 同じレポート形式で戻る

```
Orchestrator → Agent Bridge → Delegate (Cursor CLI)
                              → Delegate (Codex)
                              → Delegate (Antigravity)
```

---

## 3. 再現可能ワークフローの実装

### 3.1 パターンA: リサーチ → 実装 → UI → デプロイ（完全自動）

```
Grok (リサーチ) → Cursor (実装 + Supabase MCP) → v0 (UI) → n8n (デプロイ通知)
```

**ステップ:**

1. **Grok Bot** で自然言語リクエストを受付（非技術メンバーでも利用可）
2. **Grok Build** がタスクを分解し、複数サブエージェントを並列実行
3. **Cursor** が Supabase MCP 経由でDBスキーマ確認・マイグレーション・Edge Functionsデプロイ
4. **v0 API** がフロントエンドUIを自動生成（`POST /api/v0/chat` でプログラム生成、4分でレビュー可能なリンク）
5. **n8n** がプレビューリンクをSlack/Notionに通知

**n8nワークフロー例:**
```json
{
  "nodes": [
    { "name": "Webhook (受付)", "type": "n8n-nodes-base.webhook" },
    { "name": "Grok リサーチ", "type": "n8n-nodes-base.httpRequest" },
    { "name": "v0 UI生成", "type": "n8n-nodes-base.httpRequest" },
    { "name": "Slack通知", "type": "n8n-nodes-base.slack" }
  ]
}
```

### 3.2 パターンB: ライブデータ収集 → 加工 → 保存（Oxylabs MCP + Supabase）

```
Oxylabs MCP (検索/スクレイプ) → n8n (加工) → Supabase MCP (保存)
```

**ユースケース: 競合展示会ブースの自動調査**

```javascript
// Cursor 内で Oxylabs MCP + Supabase MCP を連携
// 1. Oxylabs search で競合情報を取得
const competitors = await mcp.call('oxylabs', 'search', {
  query: '2026 展示会 ブースデザイン トレンド',
  source: 'web'
});

// 2. 結果を Supabase に保存
await mcp.call('supabase', 'execute_sql', {
  sql: `INSERT INTO competitor_research (data, collected_at) 
        VALUES ($1, NOW())`,
  params: [JSON.stringify(competitors)]
});
```

### 3.3 パターンC: v0 UI → n8n バックエンド（フルスタックアプリ）

**アーキテクチャ:**
- **v0**: フロントエンド生成（認証、データ入力UI、一覧表示）
- **n8n**: バックエンド（Webhook受付 → バリデーション → AI処理 → 応答）
- **接続**: v0が生成したフロントエンドが n8n の Webhook URL を呼ぶ

**実装のポイント（実測から）:**
- ファイルフィールド名を一致させる（`file`）
- Webhookノードは「Webhookノードに応答」モード（即時応答ではない）
- レスポンスヘッダーに `Content-Type` と `Content-Disposition` を含める

---

## 4. 株式会社オージャストでの適用プラン

### 4.1 適用優先順位

| 優先度 | ワークフロー | 使用ツール | 期待効果 |
|--------|------------|-----------|---------|
| **P0** | 競合ブース調査の自動化 | Oxylabs MCP + n8n | 毎月の競合分析を手動から自動へ |
| **P1** | ブースサイトUI高速プロトタイプ | v0 + n8n | デザイン確認のリードタイム短縮 |
| **P2** | 問い合わせ管理の自動化 | n8n + Supabase | リード管理の工数削減 |
| **P3** | SEOデータ収集パイプライン | Oxylabs MCP + Supabase | AI検索可視性の定期計測 |
| **P4** | 見積書自動生成 | Grok + Cursor + n8n | 見積作成時間の短縮 |

### 4.2 P0詳細: 競合ブース調査の自動化

**現状**: 毎月手動で競合サイトを巡回し、スクリーンショットを撮り、スプレッドシートにまとめている（約3〜4時間/月）

**自動化後**:

1. **Oxylabs MCP** が `search_companies` ツールで展示会ブース制作会社を検索
2. **Oxylabs MCP** が `scrape` ツールで各社の施工事例ページをMarkdown化
3. **n8n** が収集データを整形し、差分を検出
4. **Cursor + Supabase MCP** が結果をDBに保存し、レポートを生成
5. **結果**: 月次レポートが10分で完成（工数96%削減）

### 4.3 セットアップ手順

```bash
# 1. Oxylabs MCP をインストール（Claude Code / Cursor 共通）
cursor plugin marketplace add oxylabs/web-api-skills
# または
npx skills add oxylabs/web-api-skills

# 2. Supabase MCP を追加
cursor plugin marketplace add supabase/supabase

# 3. 環境変数を設定
export OXYLABS_WEB_API_KEY="<your-key>"
export SUPABASE_URL="<your-url>"
export SUPABASE_SERVICE_ROLE_KEY="<your-key>"

# 4. n8n ワークフローをデプロイ（Docker Compose）
# docker-compose.yml に n8n を追加して起動
```

### 4.4 MCP Agent Bridges による委譲パターン

```yaml
# .cursorrules または AGENTS.md に定義
orchestrator:
  role: タスク分解と品質レビュー
  model: claude-opus-5-5

delegates:
  - tool: cursor-cli
    role: コード実装
    model: claude-sonnet-5-5
  - tool: codex
    role: テスト自動化
    model: gemini-2.0-flash
  - tool: oxylabs-mcp
    role: ウェブデータ収集
  - tool: supabase-mcp
    role: バックエンド操作
```

---

## 5. セキュリティとガバナンス

### 5.1 ツール別の権限制御

| ツール | 読み取り | 書き込み | デプロイ | 推奨モード |
|--------|---------|---------|---------|-----------|
| Oxylabs MCP | ✅ 常時許可 | ❌ | ❌ | readOnlyHint 付き |
| Supabase MCP | ✅ | 手動承認 | 手動承認 | プロジェクトスコープ |
| n8n | ✅ | トリガー限定 | ❌ | 環境変数管理 |
| v0 API | ✅ | プレビューのみ | 明示的承認後 | 自動デプロイOFF推奨 |
| Grok | ✅ | ❌ | ❌ | 読み取り専用 |

### 5.2 Supabase MCP のセキュリティベストプラクティス

Supabase公式のCursorルール例:
```yaml
description: スキーマ変更後のセキュリティチェック
alwaysApply: true
After any apply_migration call, run get_advisors for both security and performance.
```

- スキーマ変更後は自動で `get_advisors` を実行（RLS欠落・未インデックス外部キーを検出）
- インタラクティブ作業では手動承認を必須
- 無人ルーティンでは読み取り専用モード

---

## 6. 導入ロードマップ

| フェーズ | 期間 | 内容 | KPI |
|---------|------|------|-----|
| **Phase 1** | 1週目 | Oxylabs MCP + n8n 接続確立 | P0 ワークフロー稼働 |
| **Phase 2** | 2週目 | Supabase MCP 連携 + データ永続化 | 競合データがDBに蓄積開始 |
| **Phase 3** | 3週目 | v0 + n8n でUIプロトタイプ自動化 | P1 ワークフロー稼働 |
| **Phase 4** | 4週目 | 全ツール統合 + ドキュメント化 | 全パイプラインが再現可能に |

---

## 7. 参考資料

- [Oxylabs web-api-skills (GitHub)](https://github.com/oxylabs/web-api-skills) — Agent skills for live web search + scrape
- [Oxylabs web-api-mcp (GitHub)](https://github.com/oxylabs/web-api-mcp) — MCP server (7 tools: search, search_companies, scrape, etc.)
- [Supabase MCP Server](https://supabase.com/docs/guides/platform/mcp) — DB queries, migrations, Edge Functions, security
- [v0 API GA (Aug 2026) — Ishan Sachdeva](https://ishansa.dev/blog/v0-api-agents-build-apps) — Programmatic app generation via HTTP
- [MCP Agent Bridges (GitHub)](https://github.com/ddzendreros/mcp-agent-bridges) — 5 MCP servers for agent-to-agent delegation
- [Grok Build + Supabase MCP (Composio)](https://composio.ai/blog/grok-build-supabase-mcp) — Multi-sub-agent parallel execution

---

## 8. まとめ

本提案の核心は「**各AIツールを単体で使うのではなく、MCPという共通プロトコルで接続し、再現可能なパイプラインにする**」ことである。

**Key Takeaway:**
- **Oxylabs MCP** がライブウェブデータ（競合調査・SEOデータ）を供給
- **v0 + n8n** がUI生成からバックエンド自動化までをカバー
- **Supabase MCP** がデータ永続化とバックエンド運用を担当
- **Cursor / Grok Build** がオーケストレーターとして全体を統制

株式会社オージャストでは、まず **P0（競合ブース調査の自動化）** から着手し、段階的に全ツールを統合することで、展示会ブース制作のリーンな自動化パイプラインを構築できる。
