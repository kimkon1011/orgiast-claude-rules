---
name: feedback-codex-do-readonly-warning-false-positive-untracked
description: codex-do.mjs の「Codex は変更を書き込めていません（read-only サンドボックス疑い）」exit 1 は、変更対象が git untracked ファイルだけの時に誤検知する（git diff --stat に出ないため）
metadata:
  node_type: memory
  type: feedback
  originSessionId: ca0e34e8-78c3-4590-95a8-4cd463037134
  modified: 2026-10-03T12:25:20.249Z
---

2026-10-03 ブース制作アプリ見積更新 fix1。Codex は `src/Phase_EstimateUpdate.js` と `test/estimateUpdate.test.mjs`（どちらも untracked）だけを編集して成功報告したが、codex-do は diff --stat に出ないので「書き込めていない」と判定し exit 1 を返した。

**Why:** codex-do の書込検知が `git diff --stat`（tracked のみ）ベース。

**How to apply:** この警告が出たら WSL 再実行の前に、指示した変更の目印文字列を対象ファイルに grep して実体確認する。入っていれば成功扱いで先へ進む。恒久対策は codex-do の検知を `git status --porcelain`（untracked 含む）＋ mtime 比較に直すこと（未実施）。関連 [[feedback_codex_wsl_git_readonly_commit]]
