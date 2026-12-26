---
name: project_nightly_batch_killed_by_autosession
description: 11/23 夜間バッチP0の正体＝自動セッションが時刻誤認で正常稼働中のバッチを taskkill。kill禁止ゲートは codex 待ち
metadata:
  node_type: memory
  type: project
  originSessionId: 9d8cbe46-e306-4f81-8bcc-bfa393372c21
  modified: 2026-11-22T18:50:03.966Z
---

2026-11-23 03:02 起動の夜間バッチは正常進行中だったが、auto-session run 2026-11-23-10 が「10:00 現在 7時間ハング」と時刻を誤認し 03:18 に taskkill /F（実経過15分）。handoff-audit-nightly は通常 約15分かかる（11/22 実測 14分48秒）。02:30 の起動は run 8 の手動試験。03:39 に schtasks /run で再実行し進行確認。

**Why:** 無人セッションは現在時刻を推測で書くことがあり、経過時間の誤認から破壊的操作に至る。
**How to apply:** 夜間バッチの生死は logs/nightly-bootstrap-<日付>.log の「対象開始/対象実行 nightly-batch.ps1」と nightly-batch-<日付>.log 最終行で判断し、開始5時間未満は kill しない。恒久策（PreToolUse kill ガード）の指示書 C:/Users/uers/AppData/Local/Temp/codex-nightly-kill-guard.md を codex 復帰（11/23 07:19）後に codex-do。kim-inbox info ki-20261122184834-0146。関連 [[project_lane_guard_budget_misjudge]]
