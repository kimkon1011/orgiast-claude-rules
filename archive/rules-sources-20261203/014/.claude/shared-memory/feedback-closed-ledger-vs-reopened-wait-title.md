---
count: 2
name: feedback-closed-ledger-vs-reopened-wait-title
description: 題名の印は「最新の待機期限 > クローズ台帳 > 閉じてよい定型文」。題名を手で戻すときは全体スイープ前に差分を見る（2026-11-09）
metadata:
  node_type: memory
  type: feedback
  originSessionId: b902186c-f0f7-4b81-85df-fae77f4d2b8b
  modified: 2026-11-09T13:06:39.151Z
---

/session-close 後も定期確認が続いたセッションで、題名【閉じて可】と本文「まだ閉じない」が食い違った。session-wait-title が closed-sessions.json を最新フッターより優先していたのが原因（PR #1792 で修正。待機期限があれば台帳から外して再開扱い）。

**Why:** Codex の初回修正は「台帳あり＋期限なしフッター」で【閉じて可】を外し、全体スイープで閉じた20件の印を消した。custom-title を手で追記して戻すと、autoAi がリセットされて題名の本文が宣言目的に置き換わる副作用もあった。

**How to apply:** 題名ロジックを変えたら、先に一部のセッションだけで試し、変化の一覧（sweepAll の titled）を変更前の題名と比べてから全体に当てる。nightly-repo は直接編集できないため、worktree で作業して pr-land か gh pr merge で取り込む。[[feedback-session-close-verdict-fixed-wording]]
