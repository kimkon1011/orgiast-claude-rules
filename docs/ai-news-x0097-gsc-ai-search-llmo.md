# AIニュース提案 [X-0097]: GSC APIで生成AI検索データを取得しLLMO測定

> **注意**: 本提案はX-0097の実装フェーズ。プロンプト先頭固定キャッシュ（Phase 1）・T3純正AI委譲（Phase 2）に続くPhase 3として、GSC Search Analytics APIの `scope: generativeAi` で生成AI検索データを取得し、LLMO（LLM最適化）の効果測定を自動化する。データ取得基盤はX-0118で既に整備済み（`tools/gsc-ai-search.mjs`）。

**GSCのSearch Analytics APIに`scope: generativeAi`を指定し、AI Overviews・AI Mode等の生成AI検索におけるクリック数・表示回数・CTRをページ別・国別・デバイス別・日付別に取得。そのデータを基にLLMO効果測定レポートを自動生成し、週次・月次の改善サイクルを回す。GA4・BigQueryと組み合わせてコンバージョンまで追跡することで、単なる表示回数増加ではなく問い合わせ増加に直結するLLMO施策を特定する。**

観測日: 2026-12-17
出典:
- Google Search Console Search Analytics API — https://developers.google.com/webmaster-tools/search-console-api-original/v3/searchAnalytics/query
- 生成AI検索データの提供開始アナウンス — Google Search Central Blog (2026年5月)
- X-0118: GSC APIで生成AI検索データを取得 — `tools/gsc-ai-search.mjs`
- X-0140: 低CTRページ分析 — `tools/gsc-ai-search-low-ctr.mjs`
- X-0007: LLMO効果測定の正しい手順 — `docs/ai-news-x0007-llmo-measurement.md`
- X-0165: LLMO計測と土台の5手順 — `docs/ai-news-x0165-llmo-measurement-five-steps.md`
- X-0181: GA4でAI検索指標を直接測定 — `docs/ai-news-x0181-ga4-ai-search-metrics.md`

---

## 1. 提案の要旨

従来のLLMO測定は、手動でChatGPT等に20問の質問を投げ、応答を目視確認する方法（X-0007）が主流だった。しかしこれでは頻度が低く、施策の効果をリアルタイムで把握できない。GSCの生成AI検索データをAPIで定期的に取得し、自動でLLMO測定レポートを生成することで、週次の改善サイクルを確立する。

| 要素 | 従来（X-0007） | 本提案（X-0097 Phase 3） |
|------|---------------|------------------------|
| 測定対象 | ChatGPT等のLLM応答の一致率 | GSC生成AI検索のクリック・表示回数・CTR |
| 頻度 | 月1回（手動） | 週次（自動） |
| データソース | 目視確認・スプレッドシート | GSC API + GA4 + BigQuery |
| 改善指標 | 一致率・引用率 | CTR・表示回数増加・コンバージョン |
| コスト | 人件費大 | API呼び出しのみ（無料枠内） |

## 2. データ取得基盤（既存）

### 2.1 gsc-ai-search.mjs（X-0118）

`tools/gsc-ai-search.mjs` は以下の機能を提供する:

- **JWT認証**: サービスアカウントキーから自動認証
- **generativeAiスコープ**: Search Analytics APIに `scope: generativeAi` を指定
- **ディメンション**: page, country, device, date の組合せ（query・positionは未対応）
- **日付範囲**: 2026-05-18 まで遡及可能
- **出力**: CSVまたはJSON

```bash
# 直近30日の生成AI検索データを取得（ページ×日付）
node tools/gsc-ai-search.mjs --fetch --days 30 --json --output seo/data/gsc-ai-30d.json

# ページ・国・デバイス・日付の組合せ
node tools/gsc-ai-search.mjs --fetch --days 30 --dimensions page,country,device,date --json
```

### 2.2 gsc-ai-search-low-ctr.mjs（X-0140）

`tools/gsc-ai-search-low-ctr.mjs` は生成AI検索の低CTRページを特定する:

```bash
node tools/gsc-ai-search-low-ctr.mjs --input seo/data/gsc-ai-30d.json
```

## 3. LLMO測定レポート（本フェーズの成果物）

### 3.1 llmo-gsc-measure.mjs

`tools/llmo-gsc-measure.mjs` は、GSC生成AI検索データを取得し、LLMO効果測定レポートを自動生成するツール。週次の cron 実行を想定。

**機能:**
1. **データ取得**: gsc-ai-search.mjs と同一の認証・API呼び出しで生成AI検索データを取得
2. **週次トレンド**: 前週比のクリック数・表示回数・CTRの増減を算出
3. **ページ別分析**: 表示回数上位ページ・CTR上位/下位ページを特定
4. **デバイス・国別内訳**: デバイス種別・国ごとのパフォーマンス
5. **LLMOスコア**: 総合的なAI検索可視性スコアを算出（表示回数・CTR・カバレッジの加重平均）
6. **レポート出力**: 人が読めるMarkdownレポートと機械可読なJSONの両方を出力
7. **改善提案**: 低CTRページ・未カバー領域に対する自動提案

```bash
# 週次LLMOレポート生成
node tools/llmo-gsc-measure.mjs --report --site https://orgiast.jp --days 7

# 月次レポート（JSON出力）
node tools/llmo-gsc-measure.mjs --report --site https://orgiast.jp --days 30 --json
```

### 3.2 レポート項目

| セクション | 内容 | 改善アクション |
|-----------|------|--------------|
| サマリ | 総表示回数・総クリック・総合CTR・前週比 | 全体傾向の把握 |
| 週次トレンド | 日別のクリック・表示回数・CTR推移 | 施策投入タイミングの評価 |
| ページランキング | 表示回数上位10ページ + CTR上位/下位10ページ | 低CTRページのタイトル・メタ改善 |
| デバイス内訳 | デスクトップ/モバイル/タブレット別の比率 | モバイル最適化の優先度判断 |
| 国別内訳 | 国別の表示回数・CTR | 海外展開の指標 |
| LLMOスコア | 0-100の総合スコア（表示回数+CTR+カバレッジ） | 長期的な改善度合いの一元指標 |
| 改善提案 | 低CTRページ・未カバー領域への具体的提案 | 次のアクション |

## 4. GA4・BigQuery連携

### 4.1 GA4連携（X-0181と連動）

GA4のSearch Consoleリンク機能を使い、AI Overviews/AI ModeのパフォーマンスをGA4レポートに統合する。Google Analytics 4 では Search Console とのリンク設定後、`ai_overviews_impressions`・`ai_overviews_clicks` 等の指標が利用可能になる。

### 4.2 BigQuery連携（既存基盤活用）

既存の `seo/gsc-bq-weekly-analysis.sql` に generativeAi スコープのデータを追加することで、BigQuery上での統合分析が可能。

```sql
-- 生成AI検索データをBigQueryで週次集計（既存クエリの拡張案）
SELECT
  date,
  SUM(clicks) AS ai_clicks,
  SUM(impressions) AS ai_impressions,
  SAFE_DIVIDE(SUM(clicks), SUM(impressions)) * 100 AS ai_ctr
FROM `project.dataset.gsc_generative_ai_*`
WHERE date >= DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY)
GROUP BY date
ORDER BY date;
```

## 5. オージャスト適用計画

### 5.1 対象サイト

| サイト | URL | 優先度 | 理由 |
|-------|-----|--------|------|
| コーポレート | https://orgiast.jp | 高 | ブース制作の主要ランディング |
| ラハイナ | https://lahaina-inn.com | 中 | 民泊予約サイト |
| 212 | https://212inc.co.jp | 中 | ブランドサイト |

### 5.2 セットアップ手順

1. **GSC認証情報の確認**:
   ```bash
   node tools/gsc-ai-search.mjs --check
   ```

2. **初回データ取得（全期間）**:
   ```bash
   node tools/llmo-gsc-measure.mjs --report --site https://orgiast.jp --days 180 --json --output seo/data/llmo-baseline.json
   ```

3. **週次cron設定**:
   ```bash
   # 毎週月曜 9:00 JST にLLMOレポート生成
   node tools/llmo-gsc-measure.mjs --report --site https://orgiast.jp --days 7 --output seo/reports/weekly-llmo-$(date +%Y%m%d).md
   ```

4. **月次分析（GA4 + BigQuery連携）**:
   GA4のSearch ConsoleリンクでAI検索指標を確認。BigQueryにデータをエクスポートして深掘り分析。

### 5.3 期待される効果

| KPI | 現状 | 3ヶ月後目標 | 測定方法 |
|-----|------|------------|---------|
| AI検索表示回数 | 未計測 | 週次+20% | llmo-gsc-measure.mjs |
| AI検索CTR | 未計測 | 5%以上 | llmo-gsc-measure.mjs |
| LLMOスコア | 未計測 | 50以上（100点満点） | llmo-gsc-measure.mjs |
| AI検索経由問い合わせ | 未計測 | 月10件以上 | GA4 + BigQuery |

## 6. 制限事項

- `scope: generativeAi` では **query（検索クエリ）** と **position（順位）** ディメンションは利用不可。どのクエリで表示されたか、何位に表示されたかは取得できない。
- データはGoogleが生成AI検索データの提供を開始した **2026年5月18日** 以降のみ利用可能。
- データ保持期間はGSC標準の **16ヶ月**。定期的なエクスポートが必要。
- GSCに生成AI検索データが十分に蓄積されていないサイトではデータが0件になる可能性がある。

## 7. 関連ツール・ドキュメント

| リソース | 説明 |
|---------|------|
| `tools/gsc-ai-search.mjs` | GSC生成AI検索データ取得（X-0118） |
| `tools/gsc-ai-search.test.mjs` | テスト11件 |
| `tools/gsc-ai-search-low-ctr.mjs` | 低CTRページ分析（X-0140） |
| `tools/llmo-gsc-measure.mjs` | LLMO測定レポート生成（本フェーズ） |
| `docs/ai-news-x0097-gsc-ai-search-llmo.md` | 本ドキュメント |
| `docs/ai-news-x0007-llmo-measurement.md` | LLMO測定の正しい手順 |
| `docs/ai-news-x0165-llmo-measurement-five-steps.md` | LLMO計測5手順 |
| `docs/ai-news-x0181-ga4-ai-search-metrics.md` | GA4でAI検索指標を直接測定 |
| `seo/gsc-bq-weekly-analysis.sql` | BigQuery週次SEO分析 |