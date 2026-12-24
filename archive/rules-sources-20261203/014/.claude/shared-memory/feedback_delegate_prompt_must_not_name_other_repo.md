---
name: feedback-delegate-prompt-must-not-name-other-repo
description: codex-do 指示書に --cwd と別のリポ絶対パスを書くと、代替AIがそちらへ直接コミットする
metadata:
  node_type: memory
  type: feedback
  originSessionId: f8ab8f7f-ae16-4f06-af85-354107cffd8f
  modified: 2026-11-09T07:33:51.518Z
---

codex-do を worktree（--cwd）で走らせるとき、指示書に「対象リポ: <元リポの絶対パス>」を書かない。2026-11-09 fallback(qwen+DeepSeek) が指示書の nightly-repo 絶対パスに従い、共有の nightly-repo（他セッションの未コミット差分あり・detached HEAD）へ直接コミットした。codex-do は「作業ツリーを1行も変更していません」で exit 1。

**Why:** 代替AIは --cwd より指示本文のパスを優先する。共有リポへの直書きは他セッション・全hookに即影響する。
**How to apply:** 指示書の対象は「カレントディレクトリ（--cwd）」とだけ書く。完了後は --cwd の git log と元リポの git log の両方を読み戻す。誤着地したら cherry-pick → 元リポは `reset --soft` + 該当ファイルだけ `restore --staged --worktree`（reset --hard 禁止）。[[feedback-concurrent-sessions-share-worktree]]
