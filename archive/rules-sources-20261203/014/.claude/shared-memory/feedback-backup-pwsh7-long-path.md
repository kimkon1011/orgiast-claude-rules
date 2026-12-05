---
count: 2
name: feedback-backup-pwsh7-long-path
description: ~/.claude の zip バックアップは PS5.1 だと 260字超パスで失敗、pwsh7 なら通る。rclone copy は staging 名で上がる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5bdec140-49ef-4aad-ac8e-690edacfd971
  modified: 2026-11-20T13:12:37.191Z
---

backup-claude-to-drive.ps1 の ZipFile.CreateFromDirectory は Windows PowerShell 5.1 では 260字超のパス（projects/<長い名>/…/tool-results/…）で「パスの一部が見つかりませんでした」と落ちる。`\\?\` 付与も PS5.1（LongPathsEnabled=0）では「無効な文字」で不可。pwsh 7.7 は 308字でも成功（2026-11-20 019 実測）。タスクの起動を pwsh.exe に変えて解決。

また rclone 代替経路は `rclone copy` のため staging 名（claude-backup-staging.zip）で上がり、読み戻し検証が claude-<host>-<date>.zip を探して失敗扱いになる（データ自体は届いている）。結果を見るときは `rclone lsl claude-backup:Claude-Backups/<host>` で実物を確認する。

**Why:** 失敗通知だけ見て「届いていない」と判断しかけた。実際は 2.35GB 到着済みだった。
**How to apply:** バックアップ失敗はログの ERROR 行と Drive 実物の両方を見る。長パス系の失敗は pwsh7 を先に試す。関連 [[project-hdd-backup]]
