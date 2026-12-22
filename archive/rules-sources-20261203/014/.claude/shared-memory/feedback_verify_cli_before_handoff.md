---
name: feedback-verify-cli-before-handoff
description: user に渡すコマンドは引数を実在確認・自分で実行してから。自分で実行できるなら渡さず結果を返す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0e1194df-392f-4fa4-af8b-7f758a8e4ba4
  modified: 2026-10-03T11:15:33.499Z
---

user に渡すコマンドは、ツールの引数を確認し自分で一度実行して成功を見てから渡す。自分で実行できるもの（ローカル CLI の読み取り等）は手順を渡さず結果だけ返す。

**Why:** 2026-10-03 fleet-mail.mjs に存在しない `list` を推測で渡し、kim がターミナルで2回失敗した（正しくは `--inbox`、既読分は `~/.claude/fleet-inbox/*.json`）。

**How to apply:** 手順書・コマンド提示の前に `--help` / Grep で引数を確認→実行。[[feedback_never_handoff_doable_work]]
