---
name: feedback-claude-resume-via-codex-do-needs-home
description: codex-do（cursor-agent）経由で claude --resume すると専用HOMEのため「No conversation found」。HOME/USERPROFILE を C:\Users\user にして直接起動する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 77922344-e5c8-4156-bc89-45db05e68c7f
  modified: 2026-11-26T13:18:39.589Z
---

codex-do.mjs の既定担当 cursor-agent は HOME を `%TEMP%\codex-do-cursor-agent-home` に差し替えて動くため、その中で `claude --resume <id> -p ...` を起動すると、この PC のセッション履歴が見えず「No conversation found with session ID」で終了コード1になる（2026-11-26 作業用008、確認待ちセッション32件の整理で3件とも失敗）。

**Why:** 答えの内容は正しくても再開自体が失敗し、失敗に気づくまで時間を失う。
**How to apply:** 既存セッションを再開するときは委譲せず、Bash から `HOME=/c/Users/user USERPROFILE='C:\Users\user' claude.exe --resume <id> --model opus --permission-mode acceptEdits --allowedTools Bash Read Edit Write Glob Grep -p "<本文>" < /dev/null` を run_in_background で直接起動する。同時に動かすのは2件まで。重複して起動しないよう、起動前にログの retry 行を確認する。関連 [[feedback-codex-do-bg-timeout-kills]]
