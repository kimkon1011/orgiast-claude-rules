---
name: reference_claude_env_daily_drive_backup
description: Claude Code 環境の日次 Google Drive バックアップの置き場所・タスク名・1クリック復元手順・全PC自動展開の仕組み
metadata: 
  node_type: memory
  type: reference
  originSessionId: 916286b3-1fdd-47fe-80cb-31d8ca5ff7f2
  modified: 2026-09-10T04:08:31.099Z
---

PC が飛んだときの Claude Code 環境の復旧元（2026-08-31 構築、2026-09-10 に「別PCで1クリック復元」＋「全PC自動展開」へ拡張＝PR #341）。

- **バックアップの実体**: `H:\マイドライブ\Claude-Backups\<PC名>\claude-<PC名>-YYYY-MM-DD.zip`（Drive フォルダ ID `1klWxivFRqlvbeCAHDzWfpHvWEIceE1M2`、約 1.0GB/日、14 日＋毎月 1 日分 180 日保持）
- **中身**: `.claude/` 一式 ＋ `home/`（`.claude.json` `.codex` `.gemini` `.clasprc.json` `.ssh` `.gitconfig` `AppData/gh`、`scheduled-tasks/*.xml`(Orgiast*/Claude* 24 件)、`orgiast-claude-rules/` 作業ツリー(.git 除く)＋`orgiast-claude-rules.git-info.txt`、`npm-global-packages.json`、`backup-manifest.json`）
- **復元セット**（同 Drive フォルダに毎回コピー）: `復元する.bat`（ダブルクリック→y の 1 回で全復元）、`restore-claude-from-drive.ps1`（5.1 互換。`-TargetProfile <dir>` でサンドボックス検証、`-DryRun -Yes`）、`RESTORE-claude-backup.md`（手動予備）、`新しいパソコンでClaudeに貼る指示.txt`
- **kim 向け手順書 Google Doc**: 「Claude Code 復旧手順（パソコンが壊れたとき）」 https://docs.google.com/a/orgiast.jp/document/d/1oZKdWpXVAdeDQtluezzXIcvp97F8_VseUK1Sd-Ty2Vg/edit
- **仕組み**: タスク `ClaudeDailyDriveBackup` 毎日 03:40。実行は `~/.claude/tools/nightly-bootstrap.ps1 -Target tools\backup-claude-to-drive.ps1 -Shell pwsh`（`~/.claude/nightly-repo` を origin/main へ reset してから走る＝**main に入れないと反映されない**）。ログ `~/.claude/logs/backup-to-drive.log`、状態 `~/.claude/backup-to-drive-state.json`
- **全PC展開**: `tools/fleet-poller.ps1`（毎日 03:15 全PC）が `ClaudeDailyDriveBackup` 未登録なら `register-claude-backup-task.ps1` を自己修復実行。`install-orgiast.ps1` も新規PCで登録。pwsh 不在→winget 導入→powershell.exe フォールバック。Drive デスクトップ未導入 PC は winget 導入試行＋Discord 通知は 7 日に 1 回
- **失敗時のみ** Discord 通知（成功時は無音。3 日ぶりの成功だけ復旧通知）

罠:
1. Drive の `H:` は対話ログオンセッションにしか無い → タスクは Interactive 限定（「ログオンしていなくても実行」にすると毎晩失敗）
2. `~/.claude` に名前が `.` で終わるファイルがある → ステージングでサニタイズ（`home/renamed-files.txt`）
3. **`register-claude-backup-task.ps1` を worktree 等から直接実行すると本番タスクの Action がそのパスに上書きされる**（2026-09-10 Codex 検証中に実害、`%LOCALAPPDATA%\claude-backup-staging\home\scheduled-tasks\ClaudeDailyDriveBackup.xml` から復旧）。検証は `-DryRun` で行う
4. PowerShell で `$Home` `$Profile` を引数名にすると 5.1 で「read-only」エラー → `$BackupHome` 等に

関連: [[feedback_distribution_reaches_which_repo]] [[feedback_handoff_must_be_one_click]]
