---
name: feedback_timespan_maxvalue_breaks_scheduled_task
description: "Windows タスクの RepetitionDuration に [TimeSpan]::MaxValue を渡すと登録が範囲外エラーで失敗する（P3650D を使う）"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2b2713b7-7d8e-4d0e-be3e-307a9f35a151
  modified: 2026-09-02T08:07:21.680Z
---

`New-ScheduledTaskTrigger -RepetitionDuration ([TimeSpan]::MaxValue)` は **タスク登録に失敗する**。
XML が `Duration=P99999999DT23H59M59S` になり、Task Scheduler が「範囲外の値」で reject する。
繰り返しを実質無期限にしたいときは稼働中タスクと同じ **`(New-TimeSpan -Days 3650)`（= `P3650D`）** を使う。

**Why:** 2026-09-02、`OrgiastBoothFeedbackIntake` を 10分間隔へ移すスクリプトがこれで落ちた。
しかも `Register-ScheduledTask` のエラーが**非終了系**だったため `$ErrorActionPreference='Stop'` でも止まらず、
直前に `Unregister-ScheduledTask` していたので **タスクが存在しない状態のまま `OK: registered` と出力**した。
「登録した」と報告しながら実際にはタスクが消えている、という最悪の型。

**How to apply:**
- 無期限の繰り返しは `P3650D`。`[TimeSpan]::MaxValue` を書かない。
- `Register-ScheduledTask` には `-ErrorAction Stop` を付け、**さらに `Get-ScheduledTask` で存在を確認してから**成功を出す。
  cmdlet の戻りだけを信じない（[[feedback_exit0_is_not_success]] と同型）。
- `Unregister` → `Register` の順で書き換えるスクリプトは、失敗時に「タスクが無い」状態を作る。
  可能なら `Register-ScheduledTask -Force` の上書きにするか、失敗を検知して即座に報告する。
- 既に動いている同種タスクの XML を `Export-ScheduledTask` で見て真似るのが最短（推測で書かない）。

関連: [[feedback_verify_scheduled_task_actually_ran]] [[project_booth_app_feedback_and_learning_loop]]
