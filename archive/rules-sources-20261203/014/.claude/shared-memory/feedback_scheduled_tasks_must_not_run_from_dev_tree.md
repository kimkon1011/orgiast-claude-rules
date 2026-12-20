---
name: feedback_scheduled_tasks_must_not_run_from_dev_tree
description: 定期タスク(cron/タスクスケジューラ)を開発用の共有ツリーから走らせない。専用クローンを毎回originへ同期してから起動する。共有ツリーを一度mainに戻しても翌日また遅れるので恒久解にならない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b154bcb5-d35b-4cfe-bbc0-0057bca4c9e3
  modified: 2026-08-31T03:01:00.220Z
---

**定期タスクが読むリポと、セッションが作業するリポを同じにしない。**

**Why（2026-08-31 実測・orgiast-claude-rules）**: 夜間バッチ5本が `~/Downloads/orgiast-claude-rules` から走っていたが、
そこは**8セッション以上が常駐する開発ツリー**で、実測 **origin/main より72コミット遅れ・未コミット80件**。
main へマージ済みの修正（PR #154 の `resolveRepoFromUrl`）が `grep -c` で **0件**＝**夜間バッチでは1つも動いていなかった**。
今朝 03:03 の実行ログも古いツリーのものだった。

**引き継ぎ票は「共有ツリーを main へ戻す」計画だったが、それは解ではない**:
①その瞬間 8セッションが実行中で、`git checkout` は HEAD を奪って全員を壊す（[[feedback_concurrent_sessions_share_worktree]]）
②開発が続く限り**翌日にはまた遅れる**。一度直す作業は恒久解にならない。

**How to apply**:
1. **定期タスク専用のクリーンなクローン**を用意する（例 `~/.claude/nightly-repo`）。
   `OrgiastAutoSession` が `~/.claude/auto-session-repo` を使っていた**前例に合わせる**。
2. 起動は**同期ラッパ経由**にする（`tools/nightly-bootstrap.ps1`・PR #172）。
   `fetch` → `reset --hard origin/main` → `clean` してから対象を起動し、**対象と同じ終了コードで exit** する。
   **同期に失敗しても中断しない**（`warn:既存版で続行`）。夜間の仕事を同期の失敗で落とさないため。
3. **スクリプト側の「リポの探し方」も同時に直す**（PR #170）。ここが最大の罠だった。
   `nightly-batch.ps1` / `fleet-poller.ps1` / `cost-loop.ps1` は `.mjs` を `$HOME\orgiast-claude-rules` から探しており、
   **専用クローンから起動しても中で開発ツリーへ戻っていた**。候補の先頭に
   `Split-Path -Parent $PSScriptRoot`（自分のリポ）を差し込む。`$HOME` 候補はフォールバックで残す。
4. **効いた証拠の取り方**: 偽の `USERPROFILE` を作り、自リポ側と `$HOME` 側に**別々のマーカー `.mjs`** を置いて起動し、
   旧版と新版で**どちらが起動されたか**を比べる（旧=HOME / 新=SELF）。grep テストだけでは「優先順の逆転」を捕まえられない。
5. **ラッパはリポの外に置く**のが本来（リポが壊れても起動できる）。ただし
   `~/.claude/tools/` への設置は auto モードの classifier が止める（永続化に該当）ので kim の承認が要る。
   リポ内から起動しても `git reset --hard` は**実行中の自分自身を上書きできる**ことは実測済み（ロックしない）。

**関連する罠**: 定期タスクの張り替え（`Set-ScheduledTask`）は**無人セッションでは classifier に止まる**が、
**対話セッションからは通る**（2026-08-31 実測）。「classifier が止めるから kim にコピペを渡す」で終わらせず、
**まず対話セッションで自分で実行する**（[[feedback_minimize_user_work_absolute]]）。張り替え前に
`Export-ScheduledTask` の XML を `~/.claude/scheduled-task-backups/` へ取る。`Set-ScheduledTask -Action` は
Action だけを差し替え、**トリガーと Principal は保持される**（実測）。

## 実施済み（2026-08-31）
`OrgiastNightlyBatch` を張り替え完了。旧: `…\Downloads\orgiast-claude-rules\tools\nightly-batch.ps1`（**91コミット遅れ**・
`makimono-drain` ステップが存在しない版）。新: `powershell.exe … -File "C:\Users\uers\.claude\nightly-repo\tools\nightly-bootstrap.ps1" -Target tools\nightly-batch.ps1`。
**同じPCにまだ6本残っている**（実ロジックが古いのは `OrgiastFeedbackIntakeFast` / `OrgiastBoothFeedbackIntake` /
`OrgiastFleetPoller` / `OrgiastPlaudToTldv` の4本。`meditation-*` 2本は `run-hidden.vbs` をランチャに使うだけで対象は別ツリー）。
棚卸しは1コマンドで出る:
`Get-ScheduledTask | ? { $_.Actions.Arguments -match 'Downloads\\orgiast-claude-rules' } | % { $_.TaskName }`

**ラッパの検証は失敗を注入して行う**（2026-08-31 実測）: 存在しない `-Target` → `error:対象が見つからない` + **exit 1**、
`exit 3` を返す `-Target` → **exit 3 をそのまま伝播**。正常系の exit 0 だけでは何も確かめられない
（[[feedback_exit_zero_hides_nightly_batch_failure]] / [[feedback_time_gated_script_skips_in_daytime]]）。

[[feedback_exit_zero_hides_nightly_batch_failure]] [[feedback_codex_tests_can_hide_broken_feature]]
