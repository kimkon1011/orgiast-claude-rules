# AIツール連携ワークフロー構築 調査レポート

**タスクID**: X-0159
**作成日**: 2026-12-21
**出典**: [oxylabs/web-api-skills](https://github.com/oxylabs/web-api-skills) README、Skills構成、MCPサーバー定義

---

## 1. Oxylabs Web API Skills 概要

### 1.1 プロジェクトの目的

Oxylabs Web API Skills は、AIコーディングエージェント（Claude Code、Cursor、Codex、Antigravityなど）から**リアルタイムWebデータ取得**を実現するためのスキルセットとMCPサーバーを提供する。

- **ライブWeb検索**: 静的検索結果ではなく、その時点のWebデータを取得
- **ページ読み取り**: 指定URLの内容を取得・解析
- **マルチAI対応**: Claude Code, Cursor, Codex, Antigravity など主要なAIエージェントで利用可能

### 1.2 提供スキル（3種類）

| スキル名 | 役割 |
|---|---|
| `oxylabs-web-api` | Web APIエンドポイントのパラメータ・レイテンシ・エラーリトライ・CLIヘルパーなどAPI運用全般 |
| `oxylabs-web-research` | 検索→ソース選択→読み取り→引用 の研究ワークフロー |
| `migrate-to-oxylabs` | Tavily/Exa/Firecrawl/Brave/Linkup からの移行支援 |

### 1.3 MCPサーバー

- エンドポイント: `https://mcp.oxylabs.io`
- 認証: `Authorization: Bearer <APIキー>`
- 課金: 正常に配信された結果のみ課金
- ライセンス: MIT

### 1.4 APIキー設定

OxylabsダッシュボードでWeb APIインスタンスを作成し専用キーを発行。キーはプラグイン設定で管理され、トランスクリプトやログに残らない設計。

---

## 2. 展示会ブース問い合わせ自動化 設計案

### 2.1 現状と課題

株式会社オージャストでは展示会ブースサイトをv0でUI生成し、Cursorでカスタマイズしている。現状の問い合わせ対応は手動で、以下の課題がある:

1. 問い合わせ内容の手動振り分け（ブース制作 vs 出展販売 vs その他）
2. 見積もり依頼への返信テンプレート手動作成
3. 返信遅延による機会損失
4. 複数チャネル（サイトフォーム、メール、LINE）の統合管理が未整備

### 2.2 設計案: n8n + Supabase ベースの自動化

#### 全体構成

```
[展示会ブースサイト]
  ↓（フォーム送信）
[n8n Webhook]
  ↓
[Supabase DB: inquiriesテーブル]
  ↓（条件分岐）
├─ n8n: AI分類（Groq/DeepSeek） → 担当振り分け
├─ n8n: テンプレート返信 → 自動返信（内容確認＋回答期限明示）
└─ n8n: Oxylabs Web API → 競合ブース情報の自動リサーチ（必要時）
```

#### Supabase スキーマ（inquiries）

```sql
CREATE TABLE inquiries (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source VARCHAR(50),           -- web_form / email / line
  company_name TEXT,
  contact_name TEXT,
  email TEXT,
  phone TEXT,
  inquiry_type VARCHAR(50),      -- booth_rental / exhibition_sales / consultation
  message TEXT,
  category VARCHAR(50),          -- AI分類結果
  assigned_to VARCHAR(100),      -- 担当者
  status VARCHAR(20) DEFAULT 'new', -- new / replied / contacted / closed
  reply_template TEXT,
  replied_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

#### n8n ワークフロー

1. **Webhook受信** → サイト/メール/LINEからの問い合わせを一括受付
2. **AI分類（Groq/DeepSeek）** → 問い合わせタイプを自動判定
3. **条件分岐**:
   - ブース制作: 見積もりテンプレート＋手動フォロー
   - 出展相談: 資料送付＋担当割り振り
   - その他: 汎用返信
4. **Oxylabs Web API**（オプション）: 競合ブースの出展情報・料金を自動でWeb検索し、見積もり根拠として活用
5. **Slack/Discord通知**: 新規問い合わせを #営業 チャンネルへ自動通知

#### オージャスト社内連携（役割・制約を考慮）

- 社外送信の承認: 佐藤優奈さん（satou@orgiast.jp）
- ブース営業メールのCC: satou@orgiast.jp（必須）
- 社外への日程調整: 秘書ツール（claude-pc.tailc5d751.ts.net/secretary/book）
- 「人の手間ゼロ」原則: AIが調べられること（競合情報・料金・納期）はAIが先に調査し、人には判断だけ仰ぐ

---

## 3. AIツール連携の設計パターン

### 3.1 ツール連携マトリクス

| ツール | 役割 | 連携パターン |
|---|---|---|
| **Grok / Gemini** | リサーチ・調査・市場分析 | Web検索API経由でn8nトリガー |
| **Cursor / Codex** | コーディング・実装 | Git連携、自動PR、CI/CD |
| **v0 / Claude Design** | UI生成・プロトタイピング | 生成HTMLをGitHub連携で取り込み |
| **n8n** | ワークフロー自動化 | Webhook + 条件分岐 + 他API連携 |
| **Supabase** | バックエンド・DB | 認証、リアルタイム購読、Edge Functions |
| **Oxylabs MCP** | ライブWebデータ取得 | MCPプロトコル経由で任意AIエージェントから利用 |
| **DeepSeek / Groq** | 分類・要約・軽量推論 | REST APIで安価に大量処理 |

### 3.2 アーキテクチャパターン

#### パターンA: イベント駆動型（展示会問い合わせに最適）

```
[外部入力] → [n8n Webhook] → [AI分類(DeepSeek/Groq)] → [条件分岐]
  → 自動返信(n8nテンプレート)
  → 担当者割り振り(Slack通知)
  → データ蓄積(Supabase)
  → リサーチ必要時(Oxylabs Web API)
```

#### パターンB: リサーチ駆動型（市場調査・競合分析）

```
[Grok/Gemini リサーチ指示] → [検索結果]
  → [Oxylabs Web APIでソース精査]
  → [DeepSeek要約]
  → [Cursorでレポート整形]
  → [Supabase保存]
```

#### パターンC: UI→コード駆動型（展示会ブースサイト制作）

```
[v0/Claude Design UI生成]
  → [GitHub連携でコード取り込み]
  → [Cursorでカスタマイズ・バックエンド実装]
  → [SupabaseでDB設計]
  → [n8nで問い合わせ自動化設定]
  → [Oxylabs MCPで公開前SEOチェック]
```

### 3.3 Oxylabs MCP の連携価値

Oxylabsは単なるスクレイピングサービスではなく、**MCPプロトコルを通じてあらゆるAIエージェントに「ライブWeb検索」能力を与える**点が画期的。

- 静的データセットに依存しない（RAGの更新不要）
- どのAIツールからもMCP経由で呼び出せる（ベンダーロックイン回避）
- 展示会ブースの競合出展情報、市場トレンド、価格帯をリアルタイム調査

### 3.4 オージャストでの実装優先順位（推奨）

1. **Phase 1: n8n + Supabase 問い合わせ自動化基盤**
   - Supabaseテーブル構築、n8n Webhook設置
   - AI分類（Groq/DeepSeek）の精度検証
   - 自動返信テンプレート整備

2. **Phase 2: 社内通知・担当割り振り**
   - Slack/Discord通知
   - 担当者割り振りルール（展示会ブース=014PC etc.）
   - 社外送信前の承認フロー（satou@CC必須）

3. **Phase 3: Oxylabs MCP 連携**
   - MCPサーバー経由のライブWeb検索
   - 競合調査の自動化

---

## 4. 結論

- **Oxylabs Web API Skills** は、AIエージェントにライブWebデータ取得能力を付与するMCPベースのスキルセット
- 展示会ブース問い合わせ自動化は **n8n + Supabase + Groq/DeepSeek分類 + Oxylabs MCP** の組み合わせで実現可能
- AIツール連携の3パターン（イベント駆動型・リサーチ駆動型・UI→コード駆動型）を使い分けることで、オージャストの業務フロー全体を効率化できる
- Phase 1から段階的に進め、各フェーズで社内ルール（湊優奈CC・社外送信承認・役割分担）と「人の手間ゼロ」原則を守る設計とする