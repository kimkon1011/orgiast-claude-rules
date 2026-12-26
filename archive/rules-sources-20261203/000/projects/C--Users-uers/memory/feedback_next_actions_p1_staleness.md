---
name: feedback_next_actions_p1_staleness
description: next-actions／タスク台帳の P1 は期限・案件日付で鮮度を確かめてから目的にする（期限切れが毎晩先頭に残る不具合あり）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 99ef75db-5a13-489e-98b9-d55285b426bf
  modified: 2026-11-28T21:23:04.517Z
  count: 9
  status: PROMOTED
---

next-actions.md の「推奨アクション」やタスク台帳（Discord/メール digest）の P1 は、期限超過が日数に関係なく +20 点され、何週間も先頭に残る（2026-11-19 実測: T-4619 外科病理学会 発送手配、期限 10/8 が 42 日後も1位）。

**Why:** 無人セッションがすでに終わった作業を目的に選び、1セッション分を浪費した。
[REDACTED]
