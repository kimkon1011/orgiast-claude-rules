---
name: feedback-rescheduled-task-first-fires-next-day
description: スケジュールタスクを当日の実行時刻より後に登録／再登録すると、その日は走らない。Last Result 267011 は「一度も実行していない」
metadata:
  type: feedback
---

`schtasks` のタスクを**その日の実行時刻を過ぎてから**登録・再登録すると、当日分は実行されず初回は翌日になる。
`Last Run Time: 1999/11/30` ＋ **`Last Result: 267011`（`0x41303` = `SCHED_S_TASK_HAS_NOT_RUN`）**が
「登録はされたが一度も走っていない」の確定シグナル。0 と並べて「成功」と読まない。

**Why:** 2026-08-30、`OrgiastAutoSessionVerify`（07:45）と `OrgiastAutoSession` の 03:20→00:30 変更を
前日の日中に入れたつもりで、引き継ぎ票に「昨夜が新構成の初回の夜」と書いた。実際は
verify は未実行（次回 08-31 07:45）、本体の Last Run は **08-30 03:20 ＝ 旧設定のまま**で、
`--count all` の夜はまだ一度も来ていなかった。**まる1セッション、存在しない判定を探しに行った**。

**How to apply:** 設定を変えた直後は「変えた」ではなく **`Last Run Time` / `Next Run Time` / `Last Result` の3つ**を
`schtasks /Query /TN <名前> /V /FO LIST` で読み、**次に実際に走るのはいつか**を引き継ぎ票に書く。
「今夜から新構成」と書く前に Next Run Time が今夜であることを見る。
関連: [[feedback_exit_zero_hides_nightly_batch_failure]] [[project_auto_session_runner]]

## 索引の要約
- Last Result 267011=未実行
