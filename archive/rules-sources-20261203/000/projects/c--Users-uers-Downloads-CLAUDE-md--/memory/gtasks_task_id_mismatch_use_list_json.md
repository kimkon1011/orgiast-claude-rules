---
name: gtasks_task_id_mismatch_use_list_json
description: Google タスク消化セッションで、URL の taskId をそのまま gtasks get に渡すと空振りする（API の実IDと別物）。list --json の rows を title 一致で引くのが確実
metadata:
  node_type: memory
  type: feedback
  originSessionId: df09ac8c-d621-4fc8-9fef-d4c8bfe63300
  modified: 2026-09-28T16:11:35.029Z
---

# Google タスクの「URL の taskId」は API の実タスクIDではない

自動セッションの目的に添えられる `MDkx…:MDow/SFh6bTFSa1h1Njh3eFkzbQ` のような ID は、
Google Tasks の URL 由来の表現で、**`gtasks get` が照合する API の task.id とは別物**。
2026-09-29 実測では URL 側 `SFh6bTFSa1h1Njh3eFkzbQ` に対し実タスクIDは
`SGh6bTFSa1h1Njh3eFkzbQ`（2文字目だけ違う）。`gtasks get` は
「タスクが見つかりません」で失敗し、listId を疑って無駄に往復する。

**How to apply:**
- タスク特定は `list --json` の `rows[]`（`{n,listId,list,taskId,title,notes,status,due}`）を
  **title の部分一致**で引く。taskId はそこから取る。以後の note / done はその taskId を使う。
- `list --json` は `flattenCache` の出力で、トップレベルは `{updatedAt, rows}`。
  `lists` を読むと空配列になり「タスクが無い」と誤認する（実測）。
- `gtasks done` 後は dump キャッシュから消えるため `get` では検証できない。
  完了の確認は `list --refresh` の総行数が1減り**対照タスクは残っている**ことを見る。
  `updatedAt` は更新されないことがあるので判定に使わない。
- 関連: [[feedback_classifier_coexistence_bash_rules]]
