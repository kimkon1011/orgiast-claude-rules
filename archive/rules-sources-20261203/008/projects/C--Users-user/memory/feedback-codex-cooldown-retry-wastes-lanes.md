---
name: feedback-codex-cooldown-retry-wastes-lanes
description: codex 冷却明けの時刻ちょうどに codex-do を再実行しても冷却が延びて全レーン停止で終わることがある
metadata:
  node_type: memory
  type: feedback
  originSessionId: bfbd9c5d-f9d5-4ed0-b048-268cccc5606a
  modified: 2026-11-28T23:15:56.207Z
---

2026-11-29、codex_cooldown が「08:09 まで」と出ていたので 08:12 に codex-do を再実行した。ところが冷却は「13:11 まで」に延びていて、cheap-first の deepseek（120秒で timeout）→ qwen（60秒間無出力）→ Codex（失敗）の順に回り、変更0件・exit 3 で終わった。cheap-first は、冷却中と表示している cheap-code:deepseek でも起動してしまう（この不具合は指示書 work-008/codex-fallback-fix-v2.md に修正対象として入れてある）。

**Why:** 冷却の終わりの時刻は、Codex の実際の利用上限に合わせて後ろへずれる。全レーン停止の状態で再実行すると、毎回約3分を無駄にし、成功率の記録も悪くなる。

**How to apply:** 再実行する直前に、codex-do の冒頭に出る冷却終了の時刻をもう一度確かめる。全レーン停止で2回失敗したら同じセッションで再試行を重ねず、next-session.md に「冷却明け以降に1回だけ実行」と書いて閉じる。関連: [[feedback-codex-do-cwd-worktree-not-nightly-repo]]
