---
name: feedback-codex-do-cwd-worktree-not-nightly-repo
description: codex-do の --cwd に nightly-repo 本体を渡すと予備AIが本体でブランチを切り替える。別 worktree を渡す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0fa14e6d-e40d-4b35-bff3-a7deaee93c53
  modified: 2026-11-28T19:12:51.627Z
---

codex-do の --cwd に ~/.claude/nightly-repo の本体を渡すと、予備の作業者（cheap-code:deepseek 等）が指示書の「worktree で作業」を守らず、本体で `git checkout -b` を実行した（2026-11-29 / セッション 0fa14e6d）。nightly-repo は他のセッションや定期処理がツールを読み込む場所で、通常は origin/main の切り離し状態。

**Why:** 本体のブランチや中身が変わると、並行するセッションや hook が別の版のツールで動いてしまう。

**How to apply:** 委譲の前に `git -C ~/.claude/nightly-repo worktree add <別ディレクトリ> -b <branch> origin/main` を監督が自分で実行し、--cwd にはその worktree を渡す。委譲が終わったら `git -C ~/.claude/nightly-repo status -sb` で本体が `HEAD (no branch)` のままか確かめる。関連: [[feedback-codex-do-spec-side-effects-block-fallback]]
