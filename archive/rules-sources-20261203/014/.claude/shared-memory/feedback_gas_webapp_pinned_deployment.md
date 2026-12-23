---
name: feedback-gas-webapp-pinned-deployment
description: GAS Web App は clasp push だけでは本番に反映されない。固定 deploymentId への clasp deploy が要る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-08-30T02:00:11.528Z
---

GAS Web App のコードを直したら、`clasp push` **だけでは本番URLに反映されない**。
本番が固定バージョンのデプロイに紐づいている場合、push はソースを更新するだけで、
`/macros/s/AKfycb.../exec` が返すのは**古いバージョンのまま**になる。

**Why:** `clasp deployments` は複数返る。`@HEAD` は常に最新を指すが、
運用URLはたいてい `@18` のような**固定バージョン**に紐づいている。
`~/.claude/fleet-sheet.env` 等に入っている実運用URLがどちらの deploymentId かを
見ないと、「push したのに何も変わらない」を静かに踏む（2026-08-30 実測。
フリート状況同期 GAS の本番は `@18` 固定で、push だけでは列が増えなかった）。

**How to apply:**
1. `clasp deployments` を実行し、実運用URL（env / 設定ファイルにある文字列）と
   **同じ deploymentId** の行を探す。`@HEAD` と取り違えない。
2. `clasp push -f` の**後に**、その deploymentId へ明示的にデプロイする:
   `clasp deploy -i <deploymentId> -d "<変更の説明>"`
   → `Deployed <deploymentId> @19` のように**版番号が上がる**ことを確認する。
3. 反映は「デプロイした」で終わりにせず、**実際にそのURLを叩いて**新しい挙動を確認する
   （[[feedback_delivery_verify_real_render]] と同じ理由）。

フリート状況同期 GAS: scriptId `1BbN5RkaSUhjQdDx8egfwMxg79tkt8j1UdepNIO45rEF6RGYy83f8T8xI` /
本番 deploymentId は `AKfycbwyZXLJsVngZQy17i8ZqsQUCRx66...`（`~/.claude/fleet-sheet.env` の URL と一致）。

関連: [[feedback_distributed_script_cache_and_versioning]] [[feedback_distributed_tooling_silent_noop]]
[[project_fleet_status_sheet_sync.md]] [[feedback_gas_clasp_unified]]
