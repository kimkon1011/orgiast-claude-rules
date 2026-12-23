---
name: feedback-autopilot-paused-handoff-clobbers-next-session
description: "autopilot が paused のまま完了済み目的で `autopilot-tick.mjs handoff` を書くと next-session.md の残TODOが丸ごと消える。目的完了時は stop で閉じる"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5f4e4bf9-8bf4-42e4-b761-640089547ce7
  modified: 2026-11-26T12:09:13.396Z
---

autopilot が pendingQuestion 付きで paused のままだと、毎時 `autopilot-tick.mjs handoff`（writeFileSync で全置換）が古い「# autopilot 引き継ぎ」を書き、他セッションが積んだ残TODOを消す（2026-11-26 再発。kim は11/25に質問へ回答済みだったのに state へ反映されていなかった）。

**Why:** 引き継ぎキューが消えると次セッションが完了済み目的から始まり、user の往復が増える。元の内容は ~/.claude/archive/next-session-YYYYMM.md のスナップショットに残るので復元は可能。

**How to apply:** session-start で next-session.md が「# autopilot 引き継ぎ」かつ完了済みなら、`~/.claude/autopilot/state.json` を見て、kim 回答済みなら `node <repo>/tools/autopilot-tick.mjs stop --reason "<回答内容>"` で止め、退避先から残TODOを復元する。根本修正（handoff を追記・差分にする）は next-session.md の【夜間】TODO に積んである。関連: [[project_pending_2026_10_04_verification]]
