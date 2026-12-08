---
name: feedback-hide-scheduled-task-console-window
description: 定期タスクの黒いコマンドウィンドウを消す方法。S4Uは管理者権限が要り Access Denied、wscript+run-hidden.vbs が正解
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 365769c7-6c8e-4945-b1bd-39a0339d9444
  modified: 2026-08-28T02:46:01.955Z
---

Windows スケジュールタスクが実行のたびに黒いコマンドウィンドウを出すのは `LogonType=Interactive` のため。**kim 機では `Set-ScheduledTask -Principal (S4U)` が「アクセスが拒否されました」で失敗する**（S4U 登録は管理者権限/SeTcbPrivilege が必要）。よって「未ログオンでも実行」への変更は選べない。

**確定策**: アクションを `C:\Windows\System32\wscript.exe //nologo "<repo>\tools\run-hidden.vbs" "<exe>" "<args>..."` にする。wscript はコンソールホストを持たないので窓が一切出ない。`run-hidden.vbs`（`orgiast-claude-rules/tools/`）は `cmd /d /s /c` で子を起動して stdout/stderr を `%USERPROFILE%\.claude\logs\<script名>.log`（1MB でローテート）へ追記し、**子の終了コードをそのまま返す**ので `LastTaskResult` が意味を保つ。WorkingDirectory も継承する。実測: 終了コード 7 が透過、日本語ログも読める、`OrgiastPlaudToTldv` を毎時これに切替済み（2026-08-28）。

**Why**: 窓が消えると同時に stdout も消えるので、リダイレクトを同じ仕組みに組み込まないと障害が無言化する（[[feedback_notifications_must_carry_new_information]] と同じ罠）。

**How to apply**: 非GUIの定期ジョブ（node/python/PowerShell の純CLI）は run-hidden.vbs 経由にする。**GUI 依存ジョブ（Chrome を実際に画面へ出す `SoulSyncChromeLauncher` 等）には使わない**（`meditation-*` は名前に反して純 node CLI なので対象で良い。中身を読んで判定すること） — [[feedback_interactive_scheduled_task_silently_skipped]] のとおりデスクトップが必要。登録スクリプト側（例 `tools/register-plaud-task.ps1`）も同時に直す（[[feedback_make_handoff_permanent_first.md]] / 再登録で窓が復活するため）。.vbs は ASCII のみで書く（[[feedback_powershell_jp_script_pitfalls]]）。

**適用済み（2026-08-28、kim機）**: 日中(04:00-24:00)に窓を出すタスクを全て潰した。`OrgiastPlaudToTldv`(毎時) / `meditation-daily-morning-0655`(06:55) / `meditation-session-check-2000`(20:00) を wscript 経由へ。深夜3時台の4本(`OrgiastNightlyBatch` 03:00 / `OrgiastFleetPoller` 03:15 / `OrgiastAutoSession` 03:20 / Growi自動クリーンアップ 03:00)は kim の指示で**そのまま**（窓が出てよい）。
**管理者権限で作られたタスクは非管理者から Set/Disable/schtasks /change すべて Access Denied**。`Start-Process powershell -Verb RunAs`（UAC 1クリック）なら通る。実際 `meditation-daily-broadcast-0729`（07:15 の no-op 化された旧タスク・2026-08-02 から無効化できずにいた）はこの方法で Disabled にできた。`-Wait` を付けず起動→後からタスク状態をポーリングすれば、user がクリックしなくてもセッションが固まらない。

**スケジュールタスクの削除/無効化は auto モードの classifier が止める**（2026-08-28 実測: `Unregister-ScheduledTask` / `schtasks /delete /f` / `Disable-ScheduledTask` すべて Blocked by classifier。※同じ `Disable-ScheduledTask` が別タスクでは classifier を通り Windows 側の Access Denied で落ちたので、判定は文脈依存）。迂回せず、**ダブルクリックで実行できる完成 .cmd を Desktop に置いて渡す**のが最短（.cmd は ASCII のみ／`schtasks /delete` は失敗時に「管理者として実行」を案内する分岐を入れておく）。タスク定義は消す前に `Export-ScheduledTask` で XML バックアップを取る。

**管理者タスクを user に消してもらう時は「自己昇格する .cmd」を渡す**（2026-08-28 実測）。`schtasks /delete` を素で書いた .cmd は Access Denied で終わり、「右クリック→管理者として実行」を案内する形になった＝手数が増える。`net session >nul 2>&1` で権限を判定し、無ければ `powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"` で自分を昇格再実行する形にすると、**ダブルクリック1回 + UAC「はい」だけ**で完了した。結果は `%USERPROFILE%\.claude\logs\<name>.log` に `RESULT=DELETED` まで書かせ、**Claude 側が read-back で不在確認**する（user に画面の文字を読み上げさせない）。ログは cmd 出力なので CP932、`Get-Content` で化けても `RESULT=` 行だけ見れば足りる。
