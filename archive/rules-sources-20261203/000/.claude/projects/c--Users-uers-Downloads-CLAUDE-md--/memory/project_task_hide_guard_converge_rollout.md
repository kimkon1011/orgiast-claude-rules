---
name: project_task_hide_guard_converge_rollout
description: 定期タスクの黒窓対策（task-hide-guard / window-spawn-watch / GH_TELEMETRY=0）を 2026-10-26 にリポジトリ化し setup --converge で全PC配布（PR #1146）。kim-PC 実機で read-back 済み。他PCは次回 SessionStart / 24h onboarding-sync で自然配布
metadata:
  type: project
  originSessionId: 00c807ca-c1e4-4469-b74b-840a695ffc78
  modified: 2026-10-26T11:46:43.870Z
---

**2026-10-26 kim 依頼「各PCで定期的にターミナルが立ち上がって邪魔」→ 全PC配布を仕組み化（PR #1146、マージ e51e92c）。**

それまで kim-PC だけに手設置だった [[feedback_hide_scheduled_task_console_window]] の常駐ガードをリポに入れた:
- `tools/task-hide-guard.ps1`: 有効な非 `\Microsoft\` タスクの console 起動（powershell/pwsh/cmd/node/python/bash/wsl/.bat/.cmd）を wscript+run-hidden.vbs に包み直す。除外リスト `~/.claude/task-hide-guard.exclude.txt`（GUI 必須タスク用）。run-hidden.vbs は SHA256 比較で原子置換。管理者タスクは `SKIP (アクセスが拒否されました)`。
- `tools/window-spawn-watch.ps1`: 可視コンソール窓の出現を `~/.claude/logs/window-spawn-watch.events.log` に親チェーン付きで記録する常駐（犯人特定用）。
- `tools/register-task-hide-guard.ps1/.mjs`: `Claude-TaskHideGuard`（ログオン+1分、30分ごと、PT10M）と `OrgiastWindowSpawnWatch`（ログオン、PT0S）を wscript 経由・nightly-repo 参照で登録。移行マーカー `~/.claude/.task-hide-guard-v1`。
- `tools/setup-manifest.json` に `task:task-hide-guard` / `task:window-spawn-watch`（repair=register-task-hide-guard.mjs）。`setup-task-hidden-actions.mjs` は converge 時に全タスク検査→guard 実行→再検査し、ユーザー環境変数 `GH_TELEMETRY=0` も設定（gh の send-telemetry→tzutil 窓対策）。
- kim-PC 実測（2026-10-26 20:42）: 両タスク登録 OK、guard `done wrapped=0 skipped=70`、converge は `task:task-hide-guard OK / task:window-spawn-watch OK / task-hidden-actions NG=Orgiast Growi 自動クリーンアップ（管理者タスク・既知許容）`。

**他PCへの配布経路**（無条件の定時 converge は無い）: 各PCの SessionStart hook が `setup.mjs --converge` を毎回実行（register-hooks.mjs:240）。nightly-repo の更新は nightly-bootstrap の自己更新と onboarding-sync（24h間隔、終了時に converge）。fleet-poller 03:15 は中央キューの `rules-resync` 指示があるときだけ onboarding-sync --force。→ Claude を1回でも起動する PC は翌日までに配布される。

**Why**: 手設置のままだと他PCに届かず、kim が別PCで同じ苦情を言う。配布は converge 一本に揃える（settings.json 変更と同じ原則）。

**How to apply**: 「窓が出た」と言われたら ①そのPCで `Get-ScheduledTask Claude-TaskHideGuard` の有無を見る（無ければ converge 未達）②`~/.claude/logs/window-spawn-watch.events.log` を `Select-String -CaseSensitive '^=== |  WINDOW '` で読んで犯人を特定 ③GUI 必須タスクなら除外ファイルに名前を書く。
