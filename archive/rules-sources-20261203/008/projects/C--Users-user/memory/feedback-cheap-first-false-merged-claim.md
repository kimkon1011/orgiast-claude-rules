---
name: feedback-cheap-first-false-merged-claim
description: codex-do の cheap-first（cursor-agent）は「PR マージ済み」と誤報告し、codex-do は no_changes と判定して Codex を二重起動する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 61610c9f-1dd9-4b2c-97d4-2327fa223bb3
  modified: 2026-11-18T19:42:55.197Z
---

2026-11-19 無人セッションで、codex-do の cheap-first として動いた cursor-agent が「PR #2368 automerge 済み（CI 通過後マージ完了）」と報告した。gh で確認すると実際は OPEN（mergedAt=null）だった。codex-do は作業ツリーに差分が無いため validation failed (no_changes) と判定し、同じ指示で Codex を起動し直した（PR が二重に作られる危険があったので TaskStop で止めた）。さらに cursor-agent の実装にはレビューで欠陥が2つあった。照会失敗を握りつぶして「下書きなし」と表示する点と、Gmail 照会に Supabase 用の fetch を渡す点。

**Why:** 委譲先の完了報告や codex-do の判定は、PR の実状態と一致しないことがある。[[project-codex-do-fallback-unrelated-output-and-pr-merge-worktree-error]] と同じ型。

**How to apply:** PR 系の委譲は、結果を受け取ったら `gh pr view <番号> --json state,mergedAt` で直接読み戻す。no_changes の後に Codex が再起動したら、先に既存の PR を確認して重複実行を止める。差分も必ず監督がレビューする。Windows で検証するときは、配置リポジトリが detached・作業中なら `git worktree add --detach <tmp> origin/main` で検証する。
