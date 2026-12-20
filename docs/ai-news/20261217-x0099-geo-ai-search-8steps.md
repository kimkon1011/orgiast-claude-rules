# X-0099: GEO/AI検索でサイト言及を増やす8ステップ

> AI News Proposal — 2026-12-17 実装版

## 概要

**GEO（Generative Engine Optimization）** — AI検索エンジン（ChatGPT / Gemini / Perplexity / Bing Copilot / Claude / AI Overviews）からのサイト引用を増やすための8ステップをツール化・文書化した。

従来のSEOは Google 検索結果での上位表示がゴールだったが、**GEO は AI が「回答の出典として」サイトを引用することを目的とする**。AI に引用される条件は従来の SEO とは異なり、以下の要素が重要：

- ページ先頭2-4文での具体的回答（直接回答最適化）
- 構造化データ（JSON-LD）の完全実装
- 権威性（被リンク・ドメインオーソリティ）
- robots.txt での AI クローラー許可
- 外部プラットフォーム（ChatGPT Business Hub / Google Business Profile）での存在感
- Bing 検索結果でのインデックス（Copilot 引用の前提）

本ツール群はこれらの要素を8ステップでカバーする。

## 8ステップ一覧

| # | ステップ | 自動化度 | 既存ツールとの連携 |
|---|----------|----------|-------------------|
| 1 | ChatGPT Business Hub — 商家資料認領・外鏈監視 | 手動ガイド | — |
| 2 | GSC Generative AIレポート — AI Overviews/AI Mode | **自動** | `gsc-ai-search.mjs` |
| 3 | Search Console Insights — 競合シェア比較 | **一部自動** | `ai-mention-checker.mjs` |
| 4 | Bing AI Performance — Copilot引用・裏検索語 | 手動ガイド + IndexNow | — |
| 5 | Bing Opportunity Queries — 競合引用機会発掘 | 手動ガイド | — |
| 6 | Microsoft Clarity — AI引用シェア無料追跡 | 手動ガイド | — |
| 7 | GA4 AIチャネル設定 — ChatGPT等の流入・CV計測 | 手動ガイド | — |
| 8 | GSCデータ定期エクスポート — 16ヶ月保持対応 | **一部自動** | `gsc-ai-search.mjs` |

## インストール

### 前提条件
- Node.js 18+
- 既存ツール群（`tools/` ディレクトリ）がインストール済み

### ツールの確認
```bash
node tools/ai-geo-eight-steps.mjs --list
node tools/ai-geo-eight-steps.mjs --check-config
```

### GSC認証情報の設定（ステップ2・8に必要）
`config/gsc-credentials.json` に Google サービスアカウントの認証情報を配置する。
詳細は `docs/gsc-credential-setup.md` を参照。

## 使い方

### 全ステップの一覧表示
```bash
node tools/ai-geo-eight-steps.mjs --list
```

### 特定ステップの実行
```bash
# ステップ2（GSC Generative AI データ取得）
node tools/ai-geo-eight-steps.mjs --step 2

# ステップ3（競合シェア比較）
node tools/ai-geo-eight-steps.mjs --step 3 --query "展示会ブース 制作 大阪"

# ステップ8（エクスポート計画）
node tools/ai-geo-eight-steps.mjs --step 8
```

### 総合レポート生成
```bash
node tools/ai-geo-eight-steps.mjs --report
node tools/ai-geo-eight-steps.mjs --report --query "展示会ブース 制作" --output geo-report.md
```

### 設定状態確認
```bash
node tools/ai-geo-eight-steps.mjs --check-config
```

## 各ステップの詳細

### ステップ1: ChatGPT Business Hub

ChatGPT Business Hub（https://business.chatgpt.com）で自社を認領すると、ChatGPT の回答内で引用元として表示される可能性が高まる。

**設定手順**:
1. https://business.chatgpt.com にアクセス
2. 自社の商家資料を認領（Claim）
3. プロフィール情報を完全に記入（住所・電話・営業時間・URL・カテゴリ）
4. ChatGPT での表示を確認

**注意**: 地域や業種によって利用できない場合がある。代替として **Google Business Profile** の情報充実が間接的に効果を持つ。

### ステップ2: GSC Generative AI レポート

Google Search Console の Search Analytics API で `scope: generativeAi` を指定し、AI Overviews や AI Mode での表示を計測する。

```bash
# 認証状態確認
node tools/gsc-ai-search.mjs --check

# データ取得（直近30日）
node tools/gsc-ai-search.mjs --fetch --dimensions page,date --days 30

# JSON出力
node tools/gsc-ai-search.mjs --fetch --dimensions page,date,country --days 30 --json
```

**ポイント**: 生成AI検索データは2026年5月18日から利用可能。クエリ別データは取得不可だが、ページ別のクリック・表示回数は把握できる。CTRが低いページは AI Overviews でのクリック率改善が必要。

### ステップ3: Search Console Insights — 競合シェア比較

DuckDuckGo 検索を利用した無料の競合分析。`ai-mention-checker.mjs` と連携して自社のAI引用状況を測定する。

```bash
# 自社の引用確認
node tools/ai-mention-checker.mjs --query "展示会ブース 制作 大阪 おすすめ"

# 競合分析のガイド表示
node tools/ai-geo-eight-steps.mjs --step 3 --query "展示会ブース 制作"
```

**分析の進め方**:
1. `ai-mention-checker` で自社のAI引用有無を確認
2. DuckDuckGo 検索結果で競合の表示状況を調査
3. SERP上位10サイトをリストアップ
4. 各サイトのAI引用可能性をスコアリング
5. ギャップ分析で自社に不足している要素を特定

### ステップ4: Bing AI Performance

Bing Copilot の引用は Bing 検索結果をベースにしている。IndexNow を使うと Bing の再クロールを待たずに素早くインデックス可能。

```bash
# IndexNow URL送信（curl）
curl "https://www.bing.com/indexnow?url=https://orgiast.jp/service/booth-construction&key=YOUR_KEY_HERE"
```

**設定手順**:
1. IndexNow API Key を生成（Bing Webmaster Tools または SEOプラグイン）
2. API Key を `https://サイト/<key>.txt` で公開
3. Bing Webmaster Tools にサイト追加 → 確認
4. Reports → AI Performance で Copilot 引用状況確認

### ステップ5: Bing Opportunity Queries

Bing Webmaster Tools の Opportunity Queries で「自社が表示されていないクエリ」を発見し、コンテンツギャップを埋める。

**手順**:
1. Bing Webmaster Tools → Reports → Opportunity Queries
2. 自社に関連するクエリを抽出
3. 該当コンテンツの有無を確認
4. 不足している場合はコンテンツを作成

### ステップ6: Microsoft Clarity

無料（月1万セッション録画まで）で AI 検索からの流入を可視化。セッション録画とヒートマップでユーザー行動を分析できる。

**設定手順**:
1. https://clarity.microsoft.com にアクセス
2. サイトを追加 → トラッキングコード設置
3. フィルター設定（参照元で AI 検索をフィルタリング）

### ステップ7: GA4 AIチャネル設定

GA4 で ChatGPT / Gemini / Perplexity / Claude からの流入をカスタムチャネル定義で個別計測する。

**推奨チャネル定義**:
| チャネル名 | 条件 |
|-----------|------|
| AI Search (ChatGPT) | source が `chatgpt.com` または `chat.openai.com` を含む |
| AI Search (Gemini) | source が `gemini.google.com` を含む |
| AI Search (Perplexity) | source が `perplexity.ai` を含む |
| AI Search (Claude) | source が `claude.ai` または `claude.site` を含む |

### ステップ8: GSCデータ定期エクスポート

GSC のデータ保持期間は16ヶ月。定期的なエクスポートで長期トレンドを維持する。

```bash
# 毎週実行推奨
node tools/gsc-ai-search.mjs --fetch --days 90 --output gsc-export-$(date +%Y%m%d).csv
```

**自動化案**:
- Windows タスクスケジューラ（毎週月曜9時）
- GitHub Actions 月次スケジュール
- cron / PowerShell スクリプト

## 数値目標

| 指標 | 現在 | 目標 | 計測方法 |
|------|------|------|---------|
| 外部収録 | 5/日 | 7/日 | `ai-mention-checker` |
| DR超過30サイト引用 | 未計測 | 増加 | GSC / Ahrefs |
| AI Overviews表示回数 | 未計測 | 表示 | `gsc-ai-search --fetch` |
| Bing Copilot引用 | 未計測 | 確認 | Bing Webmaster Tools |
| AIチャネル流入 | 未計測 | CV追跡 | GA4カスタムチャネル |

## オージャスト（orgiast.jp）適用例

展示会ブース・イベント企画サイトでの具体的な適用:

### モニタリングクエリ
- `展示会ブース 制作`
- `イベントブース デザイン`
- `大阪 展示会 施工`
- `展示会 企画 会社 おすすめ`
- `ブース設計 依頼`

### 優先アクション
1. JSON-LD（Organization + FAQPage）の実装確認 → `ai-index-audit.mjs`
2. 各ページ先頭2-4文に具体的数値＋社名を含めるよう改訂
3. `robots.txt` で AI クローラー（OAI-SearchBot / Google-Extended / PerplexityBot / Claude-Web）が許可されていることを確認
4. ChatGPT Business Hub での自社認領
5. Bing Webmaster Tools 登録 + IndexNow 設定

## 既存ツールとの連携マップ

```
ai-geo-eight-steps.mjs（統合管理）
  ├── ステップ2 → gsc-ai-search.mjs
  ├── ステップ3 → ai-mention-checker.mjs
  ├── ステップ3 → gsc-ai-search.mjs
  ├── ステップ8 → gsc-ai-search.mjs
  └── 全般 → ai-index-audit.mjs（構造化データ確認）
```

## 参考リンク

| リソース | URL |
|----------|-----|
| ChatGPT Business Hub | https://business.chatgpt.com |
| Google Search Console | https://search.google.com/search-console |
| Bing Webmaster Tools | https://www.bing.com/webmaster |
| Microsoft Clarity | https://clarity.microsoft.com |
| IndexNow | https://www.indexnow.org |
| GA4 カスタムチャネル | https://support.google.com/analytics/answer/9756891 |
| Google サービスアカウント | https://console.cloud.google.com/apis/credentials |