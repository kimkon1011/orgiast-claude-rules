---
name: feedback-check-existing-pr-before-delegate
description: 無人セッションで実装を委譲する前に gh pr list --search で同件 PR を確認する（session-claims は PR を見ない）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 65877c63-6a2f-41ea-ab3e-c3ef66121b94
  modified: 2026-11-18T22:20:02.950Z
  count: 3
  status: PROMOTE
---

2026-11-19 無人起動で external-waiting の Gmail 403 再試行を委譲したが、同件 PR が既に2本（#2298 11/17・#2370 11/19 06:15 別セッション、CI 成功）あり、委譲作業は重複になった。委譲結果は nightly-repo の rescue コミット（5f08927f/4ef81933）に吸われ、空ブランチ fix/external-waiting-gmail-rate-retry も残った。

**Why:** session-claims は transcript の目的宣言だけを突合し、既存 PR・ブランチ・worktree を見ない。next-session の「未着手」記述も古いことがある。
**How to apply:** 実装系の目的を選んだら、委譲前に `gh pr list --search "<対象ファイル名>" --state open` と `git branch --list '*<キーワード>*'` を実行し、既存があればその PR の検証・着地に切り替える。codex-do をバックグラウンドで起動するときは timeout を 1800000 に明示する（既定 600000 で打ち切られた）。[[feedback-codex-upload-script-rerun-duplicates]]
