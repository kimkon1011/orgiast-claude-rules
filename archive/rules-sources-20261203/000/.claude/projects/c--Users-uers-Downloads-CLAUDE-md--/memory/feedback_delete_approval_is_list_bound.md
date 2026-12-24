---
name: feedback_delete_approval_is_list_bound
description: 削除許可は「提示した一覧の項目」に限る。直前の再分類で新たに safe になった項目は許可外。棚卸しツールの分類も git 実態で照合してから消す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2ff122f8-0133-46e0-bdf2-ed6407dce630
  modified: 2026-11-21T16:03:51.522Z
---

削除許可（作業ツリー・ブランチ・ファイル）は、kim に提示した一覧に載っていた項目だけに効く。「実行直前に再分類し、同じ区分に残ったものだけ消す」は**元の一覧からの絞り込み**であり、再分類で新しく safe になった項目を足してよい意味ではない。

**Why:** 2026-11-22 に worktree-inventory の再分類で新たに safe になった wt-notify10・worktrees/handoff-audit を許可外のまま remove した（無変更・ブランチ残存で復元可能だったが組織指示12違反）。同じ日に棚卸しツールが相対 gitdir を誤解決して実在作業ツリー63件を「実体なし」と誤判定しており、分類だけを信じると誤削除になる。

**How to apply:** 削除前に (1) 元の許可一覧と項目単位で突き合わせ、一覧外は残して次回の許可依頼へ回す (2) ツールの分類を git の実態（`git worktree list --porcelain` の prunable、`git status --porcelain`、ブランチ先頭=マージ済みPRの headRefOid）で照合してから実行する。関連 [[feedback_concurrent_sessions_share_worktree]]
