---
name: feedback-plan-usage-stop-not-a-fault
description: 自動再開の skipped reason=planUsageStopPct は故障ではなく使用率85%以上での見送り。claude-plan-usage.mjs --json で確かめる
metadata:
  node_type: memory
  type: feedback
  originSessionId: a8b75e4a-0de6-4f53-a86c-87c1d39e2b2a
  modified: 2026-11-30T12:11:59.987Z
---

stalled-session-resume の「期限切れ再開 N回失敗・reason: planUsageStopPct」は、Claude のプラン使用率（5時間枠か7日枠）が planUsageStopPct（既定85%）以上で再開を見送った記録。2026-11-30 21時台に実測で 7日枠92% だった。

**Why:** 通知が「原因調査・修復」として残TODOに積まれるが、修理対象はない。調べ直しに枠を使うと、残り少ない週の枠をさらに減らす。

**How to apply:** `node ~/.claude/nightly-repo/tools/claude-plan-usage.mjs --json` を1回実行し、fiveHour/sevenDay の値が85以上ならリセット時刻（resetsAt）を書いて閉じる。85未満なのに見送られているときだけ stalled-session-resume.mjs の486行目付近を調べる。
