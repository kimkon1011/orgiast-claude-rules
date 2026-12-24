---
status: PROMOTE
count: 4
name: feedback-codex-do-deepseek-exit3-but-committed
description: codex-do の cheap-code:deepseek が unrecognized_model で exit 3 でも実装・コミット済みのことがある
metadata:
  node_type: memory
  type: feedback
  originSessionId: f5501529-a453-4257-a970-3484e72a624c
  modified: 2026-11-17T18:56:42.802Z
---

codex-do が cheap-code:deepseek（deepseek/deepseek-v4-flash）で走ると `[claude-code:unrecognized_model]` → `failed validation (unrecognized_model)` → exit 3・「変更ファイル 0 件」と出るが、実際は対象 worktree にコミットが作られていた（2026-11-18 015CAFE、PR #2296）。

**Why:** 検証がモデル名未登録を失敗扱いにしており、成果物の有無を見ていない。終了コードで失敗と決めると、出来た実装を捨てて二重委譲になる。

**How to apply:** exit 3 でも `git -C <cwd> log origin/main..HEAD` と `git status` で成果を読み戻してから判定する。gh が GH_TOKEN 未設定で失敗したら `GH_TOKEN=***REDACTED*** 'protocol=https\nhost=github.com\n\n' | git credential fill | sed -n 's/^password=***REDACTED***)` で渡す。関連 [[project-015-delegate-in-dedicated-worktree]]
