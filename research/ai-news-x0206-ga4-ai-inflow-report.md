# GA4におけるAIチャットボット流入の識別・分析レポート（X-0206）

**対象**: 株式会社オージャスト（orgiast.jp）  
**作成日**: 2026-12-22  
**目的**: ChatGPT・Gemini・Perplexity等のAIチャットからの流入をGA4で識別し、成果を測定・比較する方法を確立する

---

## 1. 概要

本レポートはAIニュース提案 [X-0206]「GA4でAI流入の成果を確認する」の調査成果物である。株式会社オージャストの展示会ブース制作サイト（orgiast.jp）を対象に、GA4を用いて①ChatGPTやGeminiなどAIチャットサービスからの流入数・CV数・CVRの確認、②自然検索経由のCVRとの比較、③AI経由で問い合わせにつながっているランディングページの確認を行う。

## 2. AI流入の定義と識別方法

### 2.1 AIチャットサービスの識別

各AIサービスのGA4上での識別方法は以下の通り：

| AIサービス | リファラー（参照元） | GA4での分類 | 識別容易性 |
|---|---|---|---|
| ChatGPT（Web検索機能） | chatgpt.com | Referral / Direct | △（アプリ内ブラウザはリファラー無し） |
| Gemini | gemini.google.com | Referral | ○ |
| Perplexity | perplexity.ai | Referral / Bot | ○ |
| Claude（検索連携時） | claude.ai | Referral | ○ |
| Microsoft Copilot | copilot.microsoft.com, bing.com/chat | Referral | ○ |
| Grok | grok.com, x.ai | Referral | ○ |
| DeepSeek | deepseek.com | Referral | ○ |
| Felo | felo.ai | Referral | ○ |

### 2.2 AI流入の識別アプローチ

#### アプローチ① GA4探索レポート＋リファラー分析（推奨・即時対応可）

GA4の探索レポートで、`セッション参照元/メディア` ディメンションに以下の正規表現フィルタを設定する：

```
chatgpt\.com|gemini\.google\.com|perplexity\.ai|claude\.ai|copilot\.microsoft\.com|grok\.com|deepseek|felo|genspark|manus
```

**限界**: ChatGPTのアプリ内ブラウザや埋め込みブラウザではリファラーが送られないケースがあり、過小計上の可能性がある。

#### アプローチ② 既存ツール `ai-referral-report.mjs` の活用

リポジトリには `tools/ai-referral-report.mjs` が実装済み。GA4 Data APIに直接照会し、以下のデータを自動取得する：

- AI流入と自然検索の月次推移（最大15ヶ月）
- AIソース別内訳
- ページ別AI流入パフォーマンス
- 自然検索とのCVR比較

**使用方法**:
```bash
node tools/ai-referral-report.mjs --property 279040101 --months 15
```

**前提条件**: Googleサービスアカウント（SA）鍵ファイルが必要。認証はDomain-Wide Delegation（DWD）方式。

#### アプローチ③ GSC生成AIデータとの併用

GA4単体では「AI Overviewsでの表示」を直接のディメンションとして取得できない。GSCの `generativeAi` スコープのデータと組み合わせることで、AI検索全体のパフォーマンスを把握する。

```bash
# GSC生成AIデータ取得（直近90日）
node tools/gsc-ai-search.mjs --fetch --days 90 --dimensions page,date --json

# LLMO測定レポート生成
node tools/llmo-gsc-measure.mjs --report --days 90
```

### 2.3 識別の限界と注意点

| 課題 | 影響 | 対策 |
|------|------|------|
| ChatGPTアプリ内ブラウザはリファラー無し | 過小計上 | UTM無しで受け入れる。定期的なパターン見直し |
| Perplexityクローラ（Bot）と人間の流入の混在 | 指標の解釈誤り | User-Agentで分離可能な場合は分離 |
| AIサービスのリファラー仕様変更 | 識別漏れ | 月1回のリファラーパターン見直し |
| サンプルサイズ問題 | 統計的有意性の欠如 | CVR比較は参考値として扱う |

## 3. GA4での確認手順

### 3.1 探索レポートの保存手順

1. GA4管理画面 → 「探索」タブ → 「新しい探索」→「自由形式」
2. 「変数」パネルで以下を選択:
   - ディメンション: セッション参照元/メディア、ランディングページ、セッションのデフォルトチャネルグループ
   - メトリクス: セッション、エンゲージメント率、コンバージョン数、コンバージョン率
3. 「設定」タブ:
   - 行: セッション参照元/メディア
   - 値: セッション、コンバージョン率
4. 「フィルタ」→「条件」:
   - ディメンション: セッション参照元/メディア
   - マッチタイプ: 正規表現
   - 値: `chatgpt\.com|gemini\.google\.com|perplexity\.ai|claude\.ai|copilot\.microsoft\.com|grok\.com`
5. 右上の「保存」→ レポート名「AI流入分析_orgiast」

### 3.2 確認すべき指標

| 指標 | 説明 | 比較対象 |
|------|------|---------|
| セッション数 | AIチャットからの訪問回数 | 自然検索セッション数 |
| ユーザー数 | AIチャットからの訪問ユニークユーザー数 | 自然検索ユーザー数 |
| エンゲージメント率 | エンゲージメントのあったセッションの割合 | 自然検索のエンゲージメント率 |
| コンバージョン数 | 問い合わせ等のコンバージョンイベント発生数 | 自然検索のコンバージョン数 |
| コンバージョン率（CVR） | セッションあたりのコンバージョン率 | 自然検索のCVR |
| 平均エンゲージメント時間 | サイト滞在時間の平均 | 自然検索の平均滞在時間 |

## 4. 自然検索との比較方法

### 4.1 GA4探索レポートでの比較

1. 「探索」→「自由形式」
2. 行に `セッションのデフォルトチャネルグループ` を設定
3. フィルタで以下を含むセッションに限定:
   - `Organic Search`（自然検索全体）
   - または `Referral` のうち特定AIドメインのみ（個別確認用）
4. メトリクス: セッション、エンゲージメント率、コンバージョン数、コンバージョン率

**期待される出力例**:

| チャネルグループ | セッション | コンバージョン数 | CVR |
|---|---|---|---|
| Organic Search | 1,200 | 24 | 2.0% |
| Referral（chatgpt.com） | 45 | 3 | 6.7% |
| Referral（perplexity.ai） | 12 | 0 | 0.0% |

### 4.2 BigQueryを使用した詳細分析（GA4 360が必要）

GA4 360でBigQueryエクスポートが有効な場合、SQLで詳細な比較が可能：

```sql
WITH sessions AS (
  SELECT
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'source') AS source,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'medium') AS medium,
    COUNT(DISTINCT CONCAT(user_pseudo_id, '_', (
      SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id'
    ))) AS sessions,
    COUNT(DISTINCT CASE WHEN event_name = 'conversion_event'
      THEN CONCAT(user_pseudo_id, '_', (
        SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id'
      ))
    END) AS conversions
  FROM `your_project.analytics_xxxxxx.events_*`
  WHERE _TABLE_SUFFIX BETWEEN '20261122' AND '20261222'
  GROUP BY source, medium
)
SELECT
  CASE
    WHEN source IN ('chatgpt.com','perplexity.ai','gemini.google.com','claude.ai',
                    'copilot.microsoft.com','grok.com','deepseek','felo')
    THEN 'AI Inflow'
    WHEN medium = 'organic' THEN 'Organic Search'
    ELSE 'Other'
  END AS channel,
  SUM(sessions) AS sessions,
  SUM(conversions) AS conversions,
  ROUND(SUM(conversions) / NULLIF(SUM(sessions), 0) * 100, 2) AS cvr_pct
FROM sessions
GROUP BY channel
ORDER BY cvr_pct DESC;
```

### 4.3 注意点

- **サンプルサイズ問題**: AI流入は現時点では絶対数が小さい（数十セッション程度）可能性が高い
- **比較の粒度**: 同じキーワード意図で比較できない（自然検索はユーザーの自発的検索、AIはサマリからの誘導）
- **コンバージョン定義**: 「お問い合わせフォーム送信」など、ビジネス成果に直結するイベントで比較する

## 5. ランディングページ分析

### 5.1 AI流入ランディングページの特定

1. 「探索」→「自由形式」
2. 行: `ランディングページ`
3. フィルタ: AI流入条件（3.1の正規表現）
4. メトリクス: セッション数、平均エンゲージメント時間、コンバージョン数

**出力例**:

| ランディングページ | セッション | 平均エンゲージメント時間（秒） | コンバージョン数 |
|---|---|---|---|
| / | 12 | 45 | 1 |
| /booth/ | 8 | 120 | 2 |
| /case/ | 7 | 90 | 0 |
| /contact/ | 3 | 180 | 1 |

### 5.2 AI流入が優位なページの特定

ランディングページごとにAI流入と自然検索のCVRを計算し、差が大きいページを特定する。該当ページにAI特有のコンテンツ（まとめ・比較表・FAQ）が含まれているかを確認する。

### 5.3 ChatGPT回答内での出現分析（手動調査）

AIチャットがどのような文脈で自社サイトを引用しているかを把握するため、以下のプロンプトで手動確認を行う：

- 「展示会ブース制作会社を教えて」
- 「東京の展示会ブース制作会社 おすすめ」
- 「中小企業向け 展示会ブース 制作 費用」

**分析シートテンプレート**:

| 検索クエリ | AIサービス | 引用URL | コンテキスト | リンク位置 |
|---|---|---|---|---|
| 展示会ブース制作 会社 | ChatGPT | orgiast.jp/booth/ | 「実績多数」の一文で紹介 | リスト内2番目 |

## 6. 現状の課題

### 6.1 GA4設定状況

| 項目 | 状態 | 備考 |
|---|---|---|
| GA4 プロパティ | 作成済み（ID: 279040101） | 設定済み |
| GTM連携 | GTM-PF9V8SR 設置済み | 全ページにGTMスニペットあり |
| Search Console連携 | 設定済み | Generative AIレポート確認可能 |
| BigQuery Export | 未確認 | GA4 360契約の有無を確認要 |
| サービスアカウント鍵 | **不在** | `tools/ai-referral-report.mjs` 実行に必要 |

### 6.2 主要課題

1. **SA鍵の不在**: `tools/ai-referral-report.mjs` を実行するためのGoogleサービスアカウント鍵がこのPCに存在しない。鍵ファイル（`sheets-sa.json`）を入手し、所定のパスに配置する必要がある。
2. **GA4データの蓄積期間**: AI流入のデータが統計的に有意な量に達しているかは未確認。
3. **ChatGPTリファラー問題**: ChatGPTのアプリ内ブラウザ経由の流入はリファラーが付かず、計測できない。
4. **コンバージョン設定**: 問い合わせフォーム送信をコンバージョンイベントとして正確に計測できているかの確認が必要。

## 7. 推奨アクション

### P0（即日対応）

| # | アクション | 詳細 |
|---|---|---|
| 1 | GA4探索レポート「AI流入分析」を保存 | 3.1の手順でGA4画面から保存 |
| 2 | SA鍵の入手と配置 | 金さんに依頼して `sheets-sa.json` を入手し、`~/.claude/` に配置 |
| 3 | `ai-referral-report.mjs` の実行 | SA鍵配置後、GA4 AI流入レポートを生成 |

### P1（今週中）

| # | アクション | 詳細 |
|---|---|---|
| 4 | AI流入CVRと自然検索CVRの比較 | GA4探索レポートで月次比較 |
| 5 | ランディングページ別のAI流入分析 | 問い合わせにつながっているページを特定 |
| 6 | ChatGPT・Perplexityでの手動確認 | 5.3の手順でAI回答内の自社表示を確認 |

### P2（長期的施策）

| # | アクション | 詳細 |
|---|---|---|
| 7 | AIチャット用構造化データ（FAQ・HowTo）の実装 | AI流入の可視性向上 |
| 8 | 月次レポートの自動化 | `ai-referral-report.mjs` の定期実行設定 |
| 9 | BigQueryエクスポートの確認 | GA4 360契約の有無を確認 |

## 8. 参考資料

- [X-0181: GA4でAI検索指標を直接測定](docs/ai-news-x0181-ga4-gsc-ai-search-metrics.md) — GA4 Generative AIレポートの設定手順
- [X-0132: GA4でAI検索流入ページを特定](docs/ai-news/20261217-x0132-ga4-ai-search-page-identification.md) — GSC生成AIデータとの併用手法
- [X-0006: GA4データ×AIによるSEO/AIO自動改善](docs/ai-news-x0006-ga4-seo-automation.md) — GA4導入の基本手順
- `tools/ai-referral-report.mjs` — GA4 Data API照会ツール（SA鍵必須）
- `tools/gsc-ai-search.mjs` — GSC生成AIデータ取得ツール
- `tools/llmo-gsc-measure.mjs` — LLMO測定レポート生成ツール