# X-0217: 複数AIツール連携の再現可能ワークフロー

> **観測日**: 2026-12-21
> **テーマ**: Grok（リサーチ）・Cursor（コーディング）・v0（UI生成）・n8n（自動化）・Supabase（バックエンド）・Oxylabs MCP（ライブウェブデータ）を接続した再現可能ワークフローの設計と実装

---

## 1. 概要

AIツールは日々進化しているが、**ツールごとに独立して使っている限り、自動化の効果は部分最適に留まる**。本稿では**Grok・Cursor・v0・n8n・Supabase・Oxylabs MCPの6ツールを接続し、再利用可能なワークフローとしてパッケージ化**する方法を提案する。

特に**「再現可能性」（同じ手順で何度でも同じ結果を得られる）** を重視し、ワークフロー全体をコードと設定ファイルで管理するアプローチを採る。

**6ツールの役割**:

| ツール | 役割 | ワークフロー内での位置 |
|--------|------|---------------------|
| Grok | リサーチ・分析 | 要件調査・競合分析・コンテンツ企画の起点 |
| Cursor | コーディング | コード生成・編集・リファクタリング |
| v0 | UI生成 | プロトタイプ・デザインラフ・コンポーネント生成 |
| n8n | 自動化オーケストレーション | 各ツール間の接続・スケジュール実行・エラーハンドリング |
| Supabase | バックエンド | データ永続化・認証・リアルタイム同期 |
| Oxylabs MCP | ライブデータ取得 | Webスクレイピング・価格監視・構造化データ抽出 |

**出典**:
- Grok APIドキュメント（xAI、2026年12月時点）
- Cursor公式ドキュメント（コード生成・MCP連携）
- v0（Vercel）公式ドキュメント（UI生成・エクスポート）
- n8n公式ドキュメント（ワークフロー自動化）
- Supabase公式ドキュメント（BaaS・リアルタイム機能）
- Oxylabs MCP（Model Context Protocol）仕様
- [X-0176] n8n等ツール接続でAIワークフロー構築
- [X-0182] 15スキル連携の再現可能AIサイト構築
- [X-0195] ワークフロー用7無料GitHubリポジトリ
- 投稿「複数AIツール連携の再現可能ワークフロー」

---

## 2. 問題: ツール間の分断による非効率

### 2.1 ツールごとに独立した作業の実態

| 問題 | 現象 | 影響 |
|------|------|------|
| リサーチと実装の分断 | Grokで調査した内容を手動でCursorに転記 | 情報の欠落・転記ミス・作業時間の増加 |
| UIとコードの乖離 | v0で生成したUIを手作業でコードに起こす | デザインの劣化・再現性の喪失 |
| データ収集の手動依存 | 毎回手動でWebサイトを確認 | 属人化・更新忘れ・ミスの温床 |
| バックエンドとの統合漏れ | Supabaseスキーマとフロントエンドコードの不整合 | 結合テストでの手戻り |

### 2.2 再現不可能なワークフローのコスト

手動のツール間転記が発生するたびに、以下のコストが発生する:

1. **転記コスト**: Grokの分析結果をCursorに手入力（1回あたり15〜30分）
2. **整合性コスト**: v0のUIデザインと実際のコードの差異修正（1回あたり30〜60分）
3. **再現コスト**: 同じ作業を別の案件で再現するのに最初からやり直し（案件あたり2〜4時間）
4. **属人化コスト**: 特定の人のみがワークフロー全体を把握

---

## 3. 提案: 再現可能な6ツール連携アーキテクチャ

### 3.1 全体構成

```
[Grok] → リサーチ・要件分析
   ↓ (MCP)
[Cursor] → コーディング
   ├── [v0] → UIコンポーネント生成（Cursorから呼び出し）
   └── [Supabase] → スキーマ定義・API生成
       ↓ (Git Push)
[n8n] → 自動化ハブ
   ├── [Oxylabs MCP] → ライブWebデータ収集
   ├── [Supabase] → データ永続化・更新トリガー
   └── [各種サービス] → 通知・デプロイ
```

### 3.2 各ツールの接続ポイント

#### Grok → Cursor（MCP経由）

Grokでリサーチした結果をMCP（Model Context Protocol）を通じてCursorに渡す。Cursorの`.cursorrules`にGrokの出力形式を定義しておくことで、Grokの分析結果から直接コード生成が可能になる。

```mermaid
flowchart LR
    G[Grokでリサーチ] -->|MCP/ファイル| C[Cursorで実装]
    C -->|結果をMCPで返送| G
    G -->|追加調査・修正指示| C
```

**再現可能にするポイント**: Grokのリサーチプロンプトと出力形式を`.grok/prompts/`に保存し、Cursorの`.cursorrules`で読み込むことで、同じリサーチをいつでも再実行できる。

#### Cursor → v0（CLI/MCP連携）

Cursorからv0のCLIを呼び出し、UIコンポーネントを生成する。v0で生成したReact/Next.jsコンポーネントを直接Cursorのプロジェクトに取り込む。

```mermaid
flowchart LR
    C[Cursorで要件定義] -->|プロンプト生成| V[v0でUI生成]
    V -->|コンポーネントエクスポート| C
    C -->|コードに統合・調整| P[プロジェクト]
```

**再現可能にするポイント**: v0の生成プロンプトを`docs/ui-prompts/`に保存し、バージョン管理する。同じプロンプトから同じUIが再生成できることを確認する。

#### Cursor → Supabase（自動スキーマ生成）

CursorでSupabaseのスキーマ定義（`schema.sql`）を作成し、マイグレーションファイルとして管理。Supabase CLIで自動反映。

```sql
-- 例: 展示会ブース案件管理テーブル
CREATE TABLE booth_projects (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  client_name TEXT NOT NULL,
  booth_size TEXT NOT NULL,
  event_name TEXT NOT NULL,
  status TEXT DEFAULT 'draft',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
```

**再現可能にするポイント**: スキーマ変更は全てマイグレーションファイルとして`supabase/migrations/`に保存し、`supabase db push`で再現する。

#### n8n → Oxylabs MCP（定期データ収集）

n8nのスケジュールトリガーからOxylabs MCPを呼び出し、ライブWebデータを収集。結果をSupabaseに保存する。

```
トリガー: Cron（毎日 08:00 / 毎週月曜 09:00）
  ↓
Oxylabs MCP: 対象URLを指定してスクレイピング
  ↓
データ整形: 抽出したデータを構造化
  ↓
Supabase保存: テーブルにupsert
  ↓
Cursor通知: 新規データがあればCursorに分析依頼（MCP経由）
```

**再現可能にするポイント**: n8nのワークフロー定義をJSONとして`workflows/`にエクスポートし、Git管理する。`n8n import:workflow --input=workflows/`でいつでも再インポートできる。

### 3.3 再現可能性を担保する4つの仕組み

1. **プロンプトのバージョン管理**: 各AIツールへの指示は全て`.ai-prompts/`ディレクトリにMarkdownで保存し、Git管理する
2. **ワークフロー定義のコード化**: n8nのワークフローはJSONエクスポートし、`workflows/`で管理
3. **スキーマのマイグレーション管理**: Supabaseのスキーマ変更は全て`supabase/migrations/`に集約
4. **環境変数の一元管理**: APIキー・接続先は`.env.example`にテンプレート化し、各開発者が自身の`.env`をコピーして利用

---

## 4. 実装例: オージャスト展示会ブースサイト構築

株式会社オージャストの実際のサイト（[orgiast.jp](https://orgiast.jp)）を題材に、展示会ブース制作事例ページとイベント問い合わせフォームを構築するワークフローを示す。

### 4.1 ワークフロー全体

```
Phase 1: リサーチ（Grok）
  ├── 競合の展示会ブース制作会社のサイト構成を分析
  ├── オージャストの既存事例ページを調査
  └── 効果的な事例紹介の構成案を生成

Phase 2: UI設計（v0）
  ├── 事例ギャラリーページのプロトタイプ生成
  ├── イベント告知カードコンポーネント生成
  └── 問い合わせフォームのUI生成

Phase 3: 実装（Cursor + Supabase）
  ├── v0のコンポーネントをNext.jsプロジェクトに統合
  ├── Supabaseでお問い合わせテーブル作成
  └── APIエンドポイント（Edge Functions）の実装

Phase 4: 自動化（n8n + Oxylabs MCP）
  ├── お問い合わせ通知ワークフロー
  ├── 競合サイトの更新監視
  └── サイトパフォーマンス定期チェック
```

### 4.2 Phase 1: Grokによるリサーチ

Grokに以下のプロンプトでリサーチを依頼する（`.ai-prompts/research/booth-competitor-analysis.md`として保存）:

```markdown
# 役割
あなたは展示会業界のマーケットアナリストです。

# タスク
以下のURLから展示会ブース制作会社のサイト構成を分析し、
JSON形式で出力してください。

# 対象URL
- https://orgiast.jp（オージャスト）
- <競合A>
- <競合B>

# 出力形式
{
  "company": "会社名",
  "topPageStructure": ["セクション1", "セクション2", ...],
  "caseStudyPages": {
    "count": 数値,
    "format": "一覧/詳細の構造",
    "features": ["特徴1", "特徴2", ...]
  },
  "ctaStrategy": "CTAの配置と種類"
}
```

### 4.3 Phase 2: v0によるUI生成

v0に以下のプロンプトでUIコンポーネントを生成させる（`docs/ui-prompts/booth-gallery.md`として保存）:

```
Next.js + Tailwind CSSで、展示会ブース制作事例のギャラリーページを作成してください。

要件:
- グリッドレイアウト（3列、レスポンシブで1列に）
- 各カードに: サムネイル画像、ブースタイトル、イベント名、制作年月
- ホバーで拡大表示アニメーション
- フィルター機能（年別・業種別）
- ページネーション（1ページ9件）

カラー: オージャストのブランドカラー（青系統）に合わせて
```

v0で生成したコンポーネントを`components/booth-gallery.tsx`としてエクスポートし、Cursorプロジェクトに直接取り込む。

### 4.4 Phase 3: Cursor + Supabase実装

Cursorで以下の実装を行う:

1. **Supabaseスキーマ定義**（`supabase/migrations/001_create_inquiries.sql`）:
```sql
CREATE TABLE inquiries (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  company_name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  inquiry_type TEXT NOT NULL, -- 'booth', 'event', 'other'
  message TEXT NOT NULL,
  status TEXT DEFAULT 'unread',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Row Level Security
ALTER TABLE inquiries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow anon insert" ON inquiries FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Allow authenticated read" ON inquiries FOR SELECT TO authenticated USING (true);
```

2. **Edge Functions**（`supabase/functions/send-notification/index.ts`）:
```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

serve(async (req) => {
  const { record } = await req.json()
  // n8n webhook or Slack通知
  await fetch(Deno.env.get('N8N_WEBHOOK_URL')!, {
    method: 'POST',
    body: JSON.stringify({
      type: 'new_inquiry',
      company: record.company_name,
      email: record.email,
    })
  })
  return new Response('ok', { status: 200 })
})
```

3. **問い合わせフォーム統合**: v0生成のフォームコンポーネントにSupabaseクライアントを接続

### 4.5 Phase 4: n8n + Oxylabs MCP自動化

n8nワークフロー定義（`workflows/inquiry-notification.json`）:

```json
{
  "name": "お問い合わせ通知",
  "nodes": [
    {
      "type": "webhook",
      "trigger": "Supabase database webhook (inquiries INSERT)",
      "position": [0, 0]
    },
    {
      "type": "oxylabs-mcp",
      "config": {
        "source": "universal",
        "url": "https://orgiast.jp/company",
        "parse": true
      }
    },
    {
      "type": "slack",
      "config": {
        "channel": "#inquiries",
        "message": "新規お問い合わせ: {{$json.company_name}}（{{$json.inquiry_type}}）"
      }
    },
    {
      "type": "google-sheets",
      "config": {
        "sheetId": "---",
        "range": "A:E",
        "operation": "append"
      }
    }
  ]
}
```

---

## 5. オージャスト適用シナリオ

### 5.1 展示会ブース制作の案件管理ワークフロー

| フェーズ | 使用ツール | 作業内容 | 成果物 |
|---------|-----------|---------|--------|
| リサーチ | Grok | 競合分析・トレンド調査 | 分析レポート（JSON） |
| 企画 | Cursor + v0 | ブースデザイン案・見積書生成 | UIプロトタイプ + 見積テンプレート |
| 制作管理 | n8n + Supabase | タスク管理・進捗追跡 | Supabaseテーブル + n8n自動通知 |
| データ収集 | Oxylabs MCP | 出展者リスト・会場情報の自動取得 | 構造化データ（Supabase保存） |
| レポート | n8n + Slack | 週次進捗レポート自動生成 | Slack通知 + Google Sheets集計 |

### 5.2 イベント告知ページの自動生成

Grokでイベント情報をリサーチ → v0で告知ページのUIを生成 → Cursorで実装 → Supabaseで参加者管理 → n8nでリマインダー自動送信:

```
Grok: イベント情報収集（日時・場所・登壇者）
  ↓（データをJSONで出力）
v0: 告知ページのプロトタイプ生成
  ↓（コンポーネントをエクスポート）
Cursor: Next.jsプロジェクトに統合
  ↓（スキーマ定義 + API実装）
Supabase: 参加者登録DB + 管理画面
  ↓（Webhookトリガー）
n8n: 参加確認メール・リマインダー自動送信
  ↓（定期実行）
Oxylabs MCP: 参加者数の変動をモニタリング
```

### 5.3 期待効果

| 指標 | 現状（手動） | 導入後 | 削減率 |
|------|------------|-------|-------|
| リサーチ→実装のリードタイム | 2〜3日 | 4〜6時間 | 75% |
| UIプロトタイプ作成時間 | 1〜2日 | 2〜4時間 | 80% |
| バックエンド実装時間 | 1〜2日 | 2〜3時間 | 80% |
| データ収集・整形 | 週2時間 | 自動化（0時間） | 100% |
| 案件の再現性 | 毎回手動で設定 | テンプレートから即再現 | — |

---

## 6. 導入のロードマップ

### 6.1 段階的導入

**Phase 1（1週目）: 基盤構築**
- Supabaseプロジェクト作成 + スキーマ定義
- Cursor + v0の連携設定（CLIインストール）
- `.ai-prompts/`ディレクトリの作成

**Phase 2（2週目）: 自動化の基本**
- n8nのセットアップ + 簡単な通知ワークフロー
- Oxylabs MCPの接続確認
- Grokリサーチのプロンプトテンプレート作成

**Phase 3（3〜4週目）: 実案件への適用**
- 展示会ブース事例ページのリニューアル
- 問い合わせフォームの自動化
- 競合監視ワークフローの運用開始

### 6.2 必要な準備

1. **各ツールのアカウント**: Grok（xAI）、Cursor、v0（Vercel）、n8n（セルフホスト推奨）、Supabase、Oxylabs
2. **APIキーの管理**: `.env`ファイルに一元管理し、`.env.example`をテンプレートとしてGit管理
3. **ローカル開発環境**: Node.js 18+、Supabase CLI、n8n（Docker推奨）、Git

---

## 7. 関連提案

- [X-0176] n8n等ツール接続でAIワークフロー構築（ツール連携の基礎）
- [X-0182] 15スキル連携の再現可能AIサイト構築（スキル連携の応用）
- [X-0195] ワークフロー用7無料GitHubリポジトリ（導入リソース）
- [X-0196] AIコーディング設定のポータブル化（設定の再利用）
- [X-0185] Grok営業キャンペーン自動化（Grok活用の実例）
- [X-0099] 下調べを安価モデルへ委譲して上位トークンを削る（コスト最適化）

---

## 8. まとめ

複数AIツール連携の再現可能ワークフローは、**6ツールをMCP・Webhook・CLIで接続し、プロンプト・設定・ワークフロー定義を全てGit管理する**ことで実現する:

1. **Grok** → リサーチの起点、出力形式を標準化して再利用可能に
2. **Cursor** → v0・Supabaseと連携し、コード生成からバックエンドまで一貫
3. **v0** → UIプロトタイプを高速生成し、Cursorプロジェクトに直接取り込み
4. **n8n** → 全ツールの自動化ハブ、ワークフロー定義をJSONで管理
5. **Supabase** → データ永続化・リアルタイム同期・認証の基盤
6. **Oxylabs MCP** → ライブWebデータの自動収集・構造化

株式会社オージャストでは展示会ブース制作事例のサイト構築をケーススタディとし、**リサーチから実装・自動化までを再現可能なワークフローとしてパッケージ化**することで、案件ごとの工数を75〜100%削減しつつ、品質と再現性を担保する。