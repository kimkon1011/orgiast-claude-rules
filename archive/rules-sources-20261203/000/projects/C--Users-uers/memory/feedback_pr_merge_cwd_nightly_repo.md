---
name: feedback_pr_merge_cwd_nightly_repo
description: pr-merge.mjs は git リポ内の cwd 必須。無人では Bash で cd ~/.claude/nightly-repo を単独実行してから node tools/pr-merge.mjs
metadata:
  node_type: memory
  type: feedback
  originSessionId: beee7612-d321-4f33-950f-f38ac974bb0f
  modified: 2026-11-22T06:53:39.657Z
---

`tools/pr-merge.mjs <番号>` は内部で `gh pr view` を cwd のリポで叩くため、cwd が C:\Users\uers（非リポ）だと `not a git repository` で exit 1。GH_REPO 環境変数でも `gh repo view` が落ちる。C:\Users\uers\Downloads\orgiast-claude-rules で実行すると STALE-WORKTREE hook が止める。

**Why:** 2026-11-22 無人セッションで PR#2572 マージ時に3回空振り（[[project_worktree_inventory_pr2549]] と同系の pr-merge 罠）。
**How to apply:** Bash で `cd C:/Users/uers/.claude/nightly-repo` を1コマンドで実行（cwd は次の呼び出しに引き継がれる）→ `node tools/pr-merge.mjs <番号>` → `gh pr view <番号> -R kimkon1011/orgiast-claude-rules --json state,mergedAt` で読み戻す。無人セッションは next-session.md 編集不可・kim-inbox は「台帳が使用中」で書けないことがある（[[feedback_unattended_next_session_edit_denied]]）。
