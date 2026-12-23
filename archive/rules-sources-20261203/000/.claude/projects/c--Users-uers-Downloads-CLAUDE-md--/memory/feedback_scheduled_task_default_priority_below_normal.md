---
name: feedback_scheduled_task_default_priority_below_normal
description: Register-ScheduledTask の既定優先度は7(BelowNormal)で子プロセスも継承。CPU 競合時に時刻厳守タスクが飢餓停止する。-Priority 4 必須
metadata:
  node_type: memory
  type: feedback
  originSessionId: b53a19b8-1c54-4a79-81f1-8f078e7350cb
  modified: 2026-11-08T21:40:04.313Z
  count: 3
  status: PROMOTED
---

タスクスケジューラで登録したタスクは、`New-ScheduledTaskSettingsSet` で指定しないと **Priority=7（BELOW_NORMAL_PRIORITY_CLASS）** で動く。Windows は親が BelowNormal/Idle のとき子プロセスにも同じ優先度を継承させるので、wscript→cmd→node→Chrome まで全部 BelowNormal になる。通常優先度のプロセスが CPU を使い切ると、ほぼ CPU を得られず止まる。

**Why:** 2026-10-28 朝、VS Code 配下の claude.exe 57本で CPU 100% の中、瞑想会配信タスク（[[project_meditation_broadcaster]]）は 06:55 起動→node の1行目まで11分、Chrome 起動 180秒×3回タイムアウトで無配信。同じ負荷でも優先度を上げた dry-run は Chrome 起動4秒・全体46秒で成功した。

**How to apply:**
- 時刻厳守・対話に関わるタスクは `New-ScheduledTaskSettingsSet ... -Priority 2` 以上で登録する（非管理者は 2=AboveNormal が上限で、1=High は Set-ScheduledTask がアクセス拒否）。さらに High が要るなら cmd で `start "" /b /high /wait node ...`、node から子孫は `os.setPriority(pid, PRIORITY_HIGH)` で上げる（いずれも非管理者で可を実測）。既存タスクは `$t=Get-ScheduledTask X; $t.Settings.Priority=2; Set-ScheduledTask -InputObject $t`。
- 念のためプロセス側でも `os.setPriority(process.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL)` を入れる（非管理者で可、-7 を read-back 済み）。
- 「起動が異様に遅い・タイムアウト」を見たら、まず `Get-ScheduledTask X).Settings.Priority` と CPU 負荷を確認する。

**再発（2026-11-09）:** 案件情報ハブの毎時同期（OrgiastCommsHubSync）が 11/08 20:15〜11/09 04:15 に毎回失敗した。原因は claude.exe 34本による CPU 100%。起動から run() まで 1.5〜4.5 分かかり、20 秒の fetch timeout が約 94 秒後に発火していた。Priority を 7 から 4 に下げただけで 05:15 の回が成功した（起動遅れ 1.5 秒）。登録スクリプトへの反映は PR #1767。調査のはじめにこの memory を引かず、原因の特定に数時間かかった。**新しい定期タスクの登録スクリプトには必ず `-Priority` を入れ、-Ensure の判定と読み戻しにも含める。** 全 Orgiast* タスクの優先度監査は未実施（次セッションの候補）。
