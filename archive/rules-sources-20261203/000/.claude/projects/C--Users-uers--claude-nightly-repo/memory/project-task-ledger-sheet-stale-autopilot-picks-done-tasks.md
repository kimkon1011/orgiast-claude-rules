---
name: project-task-ledger-sheet-stale-autopilot-picks-done-tasks
description: タスク台帳 Sheet(1WtsSi…)の P1 は現実には完了済みが多く、autopilot の自動補充・next-actions がそれを拾う。着手前に Discord 原文で実態確認する
metadata:
  node_type: memory
  type: project
  originSessionId: c4d99cf8-5031-4474-9751-8db84d13585b
  modified: 2026-10-10T01:44:12.533Z
---

タスク台帳（Google Sheets ID 1WtsSiDlId8EgyzA15pJbeCGfvMHUgBqrUMmucax4A24 / タブ「タスク」/ 状態=M列）は Discord 発言から自動起票されるが、完了が反映されない（2026-10-09 時点: 未着手 4947 件、完了 4 件）。next-actions.md と autopilot の自動補充はこの台帳の P1 を目的として選ぶため、既に済んだ作業（例: T-3779 イージーウォール納品依頼 = 2026-10-01 発送済み）を再実行しかける。

**Why:** 2026-10-04 の stall-sweeper と 2026-10-09 の autopilot が同じ T-3779 を二度調査した。外部へ重複手配すると実害になる。

2026-10-10 追加パターン: L列が Gmail リンク（seisaku-team@orgiast.jp 受信箱）の行は、アサイングループが外部パートナーへ送った「業務確定のご連絡（返信期限付き）」が「返信待ちタスク」として起票され、H列担当が外部の個人名になる（例: T-4071 後藤大輔様 / 10/5 デュトロドライバー）。実態は Discord「アサイン相談」チャンネル(1551464210267906118)で辻有香さんが「○○様に決定・スタッフシート入力済」と報告済み。返信本文は LINE 経由のことがあり Gmail スレッドには残らない。照会は `tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "<氏名> newer_than:14d"`（kim の Gmail MCP には写らない）。

**How to apply:** 台帳由来の目的は、着手前に L列の Discord リンク先スレッドと「作業依頼完了通知bot」チャンネルで完了通知を確認する。Gmail 由来の行はアサイン相談チャンネルの「決定」報告と gmail-search で確認し、外部パートナーへは絶対に送信しない。完了済みなら外部送信せず、M列を「完了」・N列に証跡を書いて read-back し、進捗 100 で post する。関連: [[project-booth-feedback-ledger-stale]]
