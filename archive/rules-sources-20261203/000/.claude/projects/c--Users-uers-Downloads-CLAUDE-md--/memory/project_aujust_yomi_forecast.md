---
name: project_aujust_yomi_forecast
description: aujust営業アプリのリクルート式ヨミ表(/yomi)。確度別×月次売上予測。設計判断メモ
metadata:
  type: project
---

aujust-sales-automation の **ヨミ表 `/yomi`**(2026-07-31 kim要望で新設・本番稼働）。リクルート式の売上予測管理。参考: sidebizz.net/blog/sales/predict/2/, pro-pro.co.jp/information/columns/vol-06/

**確度(forecast_yomi)と重み**: 確定100% / A 90% / B 60% / C 10% / アプローチ 0%。加重予測 = Σ(sales_amount × 重み)。

**非自明な設計判断（触る前に読む）**:
- `deals.forecast_yomi` は 0009 で A/B/C の CHECK 付きで既存。0049 で `確定`/`アプローチ` を許可に拡張（CHECK 貼り直し）+ `expected_close_date` date 追加。
- 初期値 seed: 受注→`確定` / 進行中・保留・長期フォロー→`アプローチ` / 失注→null（ヨミ表から除外）。`expected_close_date = COALESCE(won_at, event_date)`。
- **金額は `sales_amount` を使う**（`estimate_amount` は全件0/空で使えない）。
- **月次バケットは `expected_close_date`**。年度は **10月〜9月**（kim明示。アプリKPIの11月開始とは別）。デフォルト年度 = 今日を含むFY、`?fy=YYYY`で切替。
- 検証済み: FY2025(2025-10〜2026-09)の確定売上 = ¥285,191,874 がダッシュボード実売上と完全一致。
- 現状 A/B/C は全件未分類（全open=アプローチ）なので加重予測=確定。ユーザーがアプローチ→A/B/Cに昇格させて使う。
- `/deals` は据え置き、ヨミ表は別ページ /yomi として追加（案件ページ置換ではない。要望あれば /deals 既定化可）。インライン編集 = `updateDealYomi`/`bulkUpdateYomi`。

関連: [[project_aujust_sales_automation]]
