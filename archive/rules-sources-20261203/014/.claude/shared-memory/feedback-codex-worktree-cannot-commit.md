---
count: 2
name: feedback-codex-worktree-cannot-commit
description: Codex(WSL sandbox) に git worktree を渡すと commit/PR は必ず失敗する。コミット・push・PR は監督が Windows 側で行う前提で渡す
metadata:
  node_type: memory
  type: feedback
  originSessionId: f8387b05-8e92-43b2-9e9f-6fb0b7f8ef73
  modified: 2026-10-22T12:05:12.135Z
---

`git worktree add` で作った作業ツリーを codex-do の `--cwd` に渡すと、Codex は実装とテストまではできるが、
commit は `.git/worktrees/<name>/index.lock: Read-only file system`（管理領域が sandbox 外）で、
PR 作成は DNS 失敗（sandbox にネットワークなし）で必ず止まる（2026-10-22 PR #982 で実測）。

**Why:** nightly-repo は並行セッションと共有なので worktree 分離は正しいが、Codex の書込み範囲は cwd 配下だけ。
**How to apply:** worktree で Codex に渡すときは指示書側の「PR 作成」を当てにせず、Codex 終了後に監督が
差分レビュー → テスト再実行 → Windows 側で commit/push/`gh pr create`。automerge ラベル付きの repo では
`pr-merge.mjs` の前に CI 通過で自動マージ済みのことがあり、その時の "not on any branch" エラーは無害
（`gh pr view <n> --json state,mergedAt` で判定）。関連 [[project-codex-delegation-broken-windows]]

## 索引の要約
- 実装・テストまで。commit/push/PR は監督が Windows 側で（2026-10-22 #982）
