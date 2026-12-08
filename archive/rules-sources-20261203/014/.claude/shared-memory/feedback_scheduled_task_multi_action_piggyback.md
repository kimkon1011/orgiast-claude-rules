---
name: feedback-scheduled-task-multi-action-piggyback
description: Windows スケジュールタスクは1つで複数 Action を持てる。新規タスク登録が通らない時は既存タスクに Action を足す。LastTaskResult は当てにならない
metadata:
  type: feedback
---

**夜間ジョブを増やすとき、新しいスケジュールタスクを登録しない。既存タスクに Action を追加する。**

`Set-ScheduledTask -TaskName '<既存>' -Action (@($t.Actions) + $new)` で足せる。
2026-09-05 実測: `OrgiastMorningBatch` の Action を 1→3 に増やして classifier も通った
（`Register-ScheduledTask` での新規登録は通らない実績がある。[[feedback_windows_scheduled_task_blocked]]）。
`OrgiastDiscordTaskDigest` が元から2 Action を持っており、これが実在の前例。

**あわせて重要: `LastTaskResult` を健全性の根拠にしてはいけない。**
2026-09-05、`OrgiastDiscordTaskDigest` の中で mail-task-digest が Gmail 404 で落ちたのに
**LastTaskResult は 0（成功）**だった。wscript/run-hidden 経由のラッパーが内側の失敗を飲み込むため、
スケジューラの終了コードは「起動できたか」しか表さない。
結果、障害は9時間気付かれず、人間が偶然「夜間何やったの」と聞いて初めて発覚した。

**How to apply:**
- 夜間ジョブの健全性は**ログ本文**を見て判定する（`tools/nightly-health.mjs` がこれをやる）。
- Action を足す時は、そのタスクに**作業ディレクトリが設定されていない**ことがあるので、
  スクリプトは cwd 非依存で書き、**別 cwd から実行して動くことを実測**してから配線する。
- 追加後は必ず `Get-ScheduledTask` で read-back して Action 数と引数を確認する。

関連: [[feedback_windows_scheduled_task_blocked]] [[feedback_per_item_404_must_not_kill_the_batch]]
