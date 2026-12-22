---
name: feedback-run-tests-from-nightly-repo-cwd
description: tools/*.test.mjs は cwd 基準でスクリプトを解決する。古い写し ~/orgiast-claude-rules を cwd にすると古い版を拾って偽の失敗になる
metadata:
  node_type: memory
  type: feedback
  originSessionId: d78c4082-45ca-4b42-afe3-bcaabb30984e
  modified: 2026-11-29T14:08:47.077Z
---

[REDACTED]

**Why:** 「このPCでだけ失敗する」と環境差を疑って調査が1セッション分ムダになった。

**How to apply:** テストは `env -C /c/Users/user/.claude/nightly-repo node --test tools/<x>.test.mjs` か、対象 worktree を cwd にして走らせる。ローカルだけ失敗したら、まず cwd の HEAD を確かめる。関連: [[project-orgiast-claude-rules-no-origin-stale]]
