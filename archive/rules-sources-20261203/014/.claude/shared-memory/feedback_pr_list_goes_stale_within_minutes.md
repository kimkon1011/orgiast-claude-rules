---
name: feedback-pr-list-goes-stale-within-minutes
description: 並行セッションが走っているので gh pr list の結果は数分で陳腐化する。PRを処理する直前に必ず取り直す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c9fe8f23-47ff-4763-95c7-d0c918941264
  modified: 2026-09-05T06:42:01.914Z
---

**`gh pr list` の結果を後の判断に使い回さない。1件処理する直前に必ず取り直す。**
このPCでは夜間 auto-session と複数の並行セッションが同じリポジトリを触るため、
open PR の一覧は**数分で古くなる**。

2026-09-05 実害: セッション冒頭に取った一覧で #258 を「open・CI green」と認識し、
scratch worktree で検証したところ main と差分ゼロだったため
「superseded なのでクローズします」というコメントを投稿した。実際には
**#258 は 01:10 に別セッションがマージ済み**で、差分ゼロはその結果だった（誤ったコメントを出して訂正）。
同じセッション中に #202 / #203 / #243 / #259 も並行セッションが処理していた。

**Why:** 「差分ゼロ」は superseded とマージ済みの両方で起きる。一覧が古いと原因を取り違え、
公開コメントに誤情報を残す。

**How to apply:**
- PR を1件処理する直前に `gh pr view <n> --json state,mergedAt,mergeable` を叩いてから動く
- 差分ゼロを見つけたら superseded と断定する前に `state` / `mergedAt` を確認する
- `gh pr merge` が `was already merged` を返しても異常ではない。read-back（`origin/main` の実ファイル確認）で
  目的が達成されていれば成功として扱う
- 誤ったコメントを公開してしまったら、消さずに訂正コメントを足す（履歴を残す）

関連: [[feedback_concurrent_sessions_share_worktree]] [[feedback_gh_pr_merge_blocked_by_classifier]]
