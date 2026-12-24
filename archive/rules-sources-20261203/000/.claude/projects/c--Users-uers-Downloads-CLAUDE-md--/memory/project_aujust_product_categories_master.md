---
name: project_aujust_product_categories_master
description: aujust商材(product_type)は設定→商材マスタで管理。テンプレ/案件のselectはDBマスタ供給、触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
  modified: 2026-08-17T10:39:02.566Z
---

aujust-sales-automation の「商材(product_type)」は **設定 → 🏷️ 商材マスタ (`/settings/product-categories`)** で管理する（2026-08-17新設）。

- テーブル `product_categories` (name unique / sort_order / is_active)。migration `0060_product_categories.sql`。IPO含む10種シード済（イベント/ブース/Reブース/学会/映像制作/WEB/クリエイティブ制作/手配/IPO/その他）。
- **固定CHECK制約は撤廃済**（旧 `product_type_check` domain CHECK を 0060 で drop）。値の正当性はアプリ側のマスタ選択で担保。新商材を足す時は設定画面から追加するだけ（コード編集不要）。
- テンプレ(new/[id])・案件(new/[id])・案件一覧フィルタの商材selectは全て共通ヘルパー `src/lib/product-categories.ts` の `getActiveProductCategories()` 供給。**もう選択肢をハードコードしない**（従来3箇所バラバラだったのを統一）。現在値がマスタに無い場合の保険optionあり。
- 書込Server Action `src/app/actions/product-categories.ts` は **createSupabaseAdminClient 経由**（RLSは excluded_companies 同様 admin書込限定だが、action自体が認証ゲート済みなので role=sales staff も self-serve で追加可能にするため）。
- behavior-keyed ロジック (`deal.product_type === "Reブース"` の見積生成出し分け、`PRODUCT_TYPE_TO_SCRIPT_CATEGORY`) は商材文字列に依存するので**商材名リネーム時は注意**（"Reブース"/"ブース"は別値、両方実在）。
- 実装は WSL Codex に委譲、監督(Claude)が verify+デプロイ。関連: [[feedback_codex_for_coding]] [[project_aujust_sales_automation]] [[feedback_sheet_full_writeback_destroys_formulas]]
