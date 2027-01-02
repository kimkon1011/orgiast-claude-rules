---
name: feedback-delegated-side-effect-wait-before-redo
description: 副作用のある操作を委譲したら、未確定報告でも自分で再実行しない（重複送信の実害）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c03f9390-3ae4-4eb0-8260-3a8695e6ec5d
  modified: 2026-09-24T09:00:43.516Z
---

送信・投稿・課金など**副作用のある操作**をサブエージェント／Codex に委譲した場合、その報告が「保留中・未確定」でも**自分で同じ操作をやり直してはいけない**。先に実際の副作用（送信ログ・inbox・API の状態）を直接照会して確定させる。

**Why:** 2026-09-24、nishi-PC への fleet-mail 通知で発生。サブエージェントが「裏で実行中・未確定」と handback → 親が自分で `--send` し直し（`mail-20260924085529929-8234`）→ その後サブエージェント側も成功していたと判明（`mail-20260924085846071-7152`）。同じ通知が nishi の inbox に2通届いた。CLAUDE.md の「Claude 側ログの不在は外部システムの不在の証拠ではない」の裏返しで、**未確定 ≠ 未実行**。

**How to apply:**
- 委譲した副作用操作の報告が未確定なら、再実行の前に必ず状態照会（fleet-mail なら相手 inbox / 送信ログ、gh なら API）。
- そもそも副作用のある1発操作は委譲せず親が直接叩くほうが安い。委譲は調査・実装・量産に限る。
- `tools/fleet-mail.mjs` は `--send` フラグ必須で `--help`/`--list` は無い（未知オプションはエラー）。送信コマンドを組むときは `parseArgs` の `flags`/`values` を確認する。

関連: [[feedback_handoff_regret_root_cause_every_time]] / [[feedback_never_handoff_doable_work]]
