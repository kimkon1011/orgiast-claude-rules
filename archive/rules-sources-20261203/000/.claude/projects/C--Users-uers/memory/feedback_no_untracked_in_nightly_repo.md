---
name: feedback-no-untracked-in-nightly-repo
description: nightly-repo/tools に PR にしない一時ツールを置くと自動同期で消える。tools-local に置く
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1f32966a-817d-43a3-8aec-997a40825d01
  modified: 2026-11-25T01:44:13.505Z
---

~/.claude/nightly-repo は自動同期で、追跡されていないファイルが消える。2026-11-25 に freee-reconnect.mjs を置いたところ、10:30 から 10:35 の間に消え、デスクトップのショートカットが壊れた。

**Why:** user に渡すショートカットの呼び出し先が消えると、user の目の前で失敗する。
**How to apply:** PR にしない一時ツールや user 用の補助スクリプトは `C:\Users\uers\.claude\tools-local\` に置く（依存パッケージは `C:\Users\uers\.claude\tools-deps`）。Codex に作らせるときも、出力先をそこに指定する。
