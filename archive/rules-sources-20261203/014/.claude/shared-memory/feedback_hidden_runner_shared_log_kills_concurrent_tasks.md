---
name: feedback_hidden_runner_shared_log_kills_concurrent_tasks
description: Windows 定期タスクが同じ秒に2本起動すると片方が rc=1・ログ0行で無音死する真因は cmd の `>>` 追記が書込共有を許さないこと。run-hidden.vbs が全タスクを -NoProfile.log 1本へ流していたため毎時衝突していた。main の修正は設置版に届かないので配布経路まで直す
metadata:
  type: feedback
  originSessionId: 3c2662c5-9828-43bf-ac75-443e16a733f4
  modified: 2026-09-03
---

**定期タスクが「rc=1・ログ0行」で死ぬ時は、PowerShell より前の cmd の `>>` を疑う。**

**Why（2026-09-03 実測・kim-PC）**: `OrgiastNightlyBatch`(03:00) / `OrgiastEveningDigest`(18:00) / `OrgiastMorningBatch`(07:00) /
`OrgiastFleetPoller`(03:15) / `OrgiastFunnelProbe`(毎時05分) / `ClaudeNightlyReloadVSCode`(06:00) が全部 `result=1` で、
bootstrap ログに「ok:開始」すら無かった。失敗した時刻は**例外なく同じ秒に別タスク（PlaudToTldv 毎時00分 / BoothFeedbackIntake 毎時x5分）が起動**していた。
機構は3段: ①`run-hidden.vbs` は `cmd.exe /d /s /c "<子> >> <log> 2>&1"` で子を起動する ②旧 vbs は args(1)=`-NoProfile` をログ名にしていたので
**全タスクが `~/.claude/logs/-NoProfile.log` 1本を共有** ③cmd の `>>` は書込共有を許さないため、先発が掴んでいる間に後発の cmd が
「別のプロセスが使用中です」で **exit 1、子(PowerShell)は起動すらしない**。PowerShell 側の try/catch・Mutex・ログリトライは一切効かない
（PR #214 の Mutex はこの死に方には無力。原因は PowerShell が始まる前）。
再現は2行: 同じログへ `>>` する cmd を1本寝かせ、もう1本 `>>` させる → 後者 exit 1 + 「使用中」。
FunnelProbe は 09-03 だけで 17回中16回 BoothFeedback に負けて**実質停止**、NightlyBatch は2晩未実行だった。

**修正は main に既にあった（PR #234: 対象スクリプト名でログを分ける）が、設置版 `~/.claude/tools/run-hidden.vbs` は
`ensure-run-hidden.ps1`（register-*.ps1 を手で叩いた時だけコピー）以外に更新経路が無く、全PCで不活性だった**。
bootstrap の自己更新は自分自身しか見ない。「main にマージ済み」＝「動いている」ではない（[[feedback_scheduled_tasks_must_not_run_from_dev_tree]] と同型）。

**How to apply**:
1. `result=1` かつ bootstrap ログ0行なら、まず**同じ秒に起動した他タスク**を `Get-ScheduledTask | Get-ScheduledTaskInfo` の LastRunTime で突合する。
2. 実行系が共有するファイル（ログ・pid・ロック）を cmd の `>>` で開いていないか見る。共有するなら PowerShell/Node 側で追記し、ファイル名はタスク毎に分ける。
3. 設置版（`~/.claude/tools/*.vbs|*.ps1`）は **sha256 をリポ版と比べる**。差があれば一時ファイル `+'.new-'+$PID` → `Move-Item -Force` で原子置換（実行中の wscript は起動時に読み切っているので安全）。
4. 検証は「衝突していた2タスクを `Start-ScheduledTask` で同一秒に起動し、両方 rc=0 かつ別ログに出る」ことで取る（16:49 実測: 両方 rc=0、`funnel-probe.log` 新設）。
5. Task Scheduler の Operational イベントログはこのPCでは**無効**（`wevtutil gl` → enabled: false）。イベントログに頼らず、タスク側ログとタスク情報で切り分ける。

別件の同時発見: `~/.claude/tools/nightly-reload-vscode.ps1`（リポ外・手設置）は `$stamp=$null; [datetime]::TryParse(..., [ref]$stamp)` が
PowerShell 5.1 で MethodCountCouldNotFindBest になり `$ErrorActionPreference=Stop` で exit 1 していた。`[datetime]$stamp=[datetime]::MinValue` が正。
`[ref]` に型無しの `$null` を渡す TryParse は 5.1 では通らない。

[[feedback_exit_zero_hides_nightly_batch_failure]] [[feedback_health_signal_is_self_report_not_exit_code]] [[feedback_scheduled_tasks_must_not_run_from_dev_tree]]
