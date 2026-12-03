---
name: project-backup-zip-nul-file-and-long-robocopy
description: "ClaudeDailyDriveBackup は PR#1476 後も「nul」ファイルで zip 作成が例外、robocopy exit=11 が 14〜17 時間化して再発（2026-11-05〜11-12）"
metadata:
  node_type: memory
  type: project
  originSessionId: 7583c5a4-cffb-4f4e-9ac6-4e70f1f9915c
  modified: 2026-11-12T13:00:37.504Z
---

PR #1476（ブラウザプロファイルの揮発ディレクトリ除外）で robocopy exit=11 は一度解消し、2026-11-04 08:43 と 11-08 10:58 の2回は zip 作成まで完了した。しかし 11-05 以降は別原因で失敗が続く。

- zip 作成の `CreateFromDirectory` が `\\.\nul`（staging 内に「nul」という名前のファイル）で例外（11/05, 11/07, 11/09）。
- robocopy exit=11 が再発し、1回の実行が 63,339 秒（11/11）・53,199 秒（11/12）と 2 時間の停止上限を大きく超えている。
- 証拠は `~/.claude/logs/backup-to-drive.log`。robocopy は /NFL なので失敗ファイル名はログに出ない。失敗ファイルを特定するには `~/.claude/autopilot/verify-robocopy-20261104.ps1`（本番と同一引数で実行し ERROR 行を抽出）を使う。

**Why:** 「robocopy exit=11 → ブラウザプロファイル除外で解決済み」と思い込むと、nul ファイルと新しいロック元を見落とす。
**How to apply:** 次の対処は (1) staging と ~/.claude 配下の `nul` 名ファイルを特定して /XF 除外または生成元を止める (2) verify スクリプトで ERROR 行から新しいロック元を特定し除外に追加 (3) 2 時間超の原因（ファイル数 50 万超・H: ドライブ同期待ち）を切り分ける。関連: [[project-autopilot-headless-cost-enforce-blocks-verify]]
