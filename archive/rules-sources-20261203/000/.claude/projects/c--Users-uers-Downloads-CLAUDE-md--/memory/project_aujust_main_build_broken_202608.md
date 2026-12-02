---
name: project-aujust-main-build-broken-202608
description: aujust の main が3週間ビルド不可だった件（依存を伴わない部分コミットが2回）。修復済み+CIにbuildを追加。本番はcost-opt-haiku運用なので気付けなかった
metadata: 
  node_type: memory
  type: project
  originSessionId: 188d3d2a-4a03-4843-898d-487bb1c51474
  modified: 2026-08-26T09:09:03.392Z
---

`aujust-sales-automation` の **`main` が 2026-08-05〜08-26 の3週間、`next build` が通らなかった**（PR #72 で修復）。

**原因は「import 文だけコミットして依存ファイルを入れ忘れる」部分コミットが2回**:
1. コミット `73f0c02`「feat: 顧客単位のメモ・対応履歴 + migration 0055」が `src/app/(dashboard)/customers/[id]/page.tsx` を +304/-147 行更新したが、
   そこが import する `src/lib/labels.ts` / `src/app/actions/sequences.ts` / `src/app/actions/exhibition.ts` /
   `src/components/BulkNextContactDateBar.tsx`（と `exhibition.ts` の依存 `src/lib/manus.ts`）を**1つもコミットしなかった**。
   `deals.ts` の `updateDealYomi` / `bulkUpdateNextContactDate` も欠落していた。
2. `src/lib/os/*` が `EstimateRow` / `EstimateItemRow` / `FreeeJournalLineRow` / `PlanRow` / `PlanTaskRow` / `TaskTemplateRow` を
   import していたが、これらは**どのブランチにも存在しなかった**（tsc 27件）。

**気付けなかった理由**: 本番は `cost-opt-haiku` からの CLI デプロイで動いており、main は本番に出ていない（[[feedback-aujust-vercel-main-clobbers-prod]]）。
かつ PR に CI が一切無かった（cron ワークフローだけ）。**型検査では `Module not found` を検出できない**ので、build を回さない限り永久に気付けない構造だった。

**How to apply**:
- **`next build` を CI ゲートに入れてある**（PR #69 で `.github/workflows/ci.yml` に typecheck + unit tests + build）。この3点セットを外さないこと。build がこの事故に対する唯一の防波堤。
- 欠落した型を補うときは**推測で書かない**。PostgREST の OpenAPI から実スキーマが取れる:
  `GET {SUPABASE_URL}/rest/v1/?apikey={key}` の `definitions.<table>.properties` にカラム名・`format`・`required`（NOT NULL）が入っている。
- **tsc は「実在しないカラム名」を検出しない**（`.update({...})` は緩く型付けされる）。DB を触る関数を移植したら、使っているカラムが実在するか `select('*').limit(1)` のキーで照合する。
- 復元元が古いブランチの場合、**ファイル全体を置き換えず必要な関数だけ移植**する（`cost-opt-haiku` は main より182コミット古い）。
- 本番 DB のスキーマは main のマイグレーションファイルより**11個進んでいる**（DB に全テーブルが実データ入りで存在）。だから今回はマイグレーションを新規作成せずコードだけ補完すれば足りた。この11個の差は未解消。

関連: [[project-aujust-sales-automation]] [[feedback-aujust-deploy-is-same-repo]] [[feedback-codex-reviews-out-of-scope-changes]]

## 索引の要約
- 部分コミット×2・CI必須・PostgREST OpenAPI
