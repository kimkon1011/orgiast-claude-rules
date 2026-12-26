---
name: feedback-auto-progress-resume-failure-chain
description: 「進捗どう？」と聞かれるまで何も来なかった原因の連鎖（期限タイトル未付与→期限切れ再開の飢餓→背景タスクがセッション終了で消える）と確認手順
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7bbe3beb-83a8-4f06-a31f-17c21436be5c
  modified: 2026-11-11T04:37:16.881Z
---

kim は「聞かなくても自動で定期的に進捗を確認・報告して」と繰り返し依頼していた（2026-11-09/11-11）。それでも動かなかった原因は3段の連鎖だった。

1. **期限タイトルが付かない**: session-wait-title.mjs がフッターの全角コロン「このセッション：」を読めず、`footerValues` が null を返していた。`catch {}` が黙って握りつぶしていた → #1776 で修正（2026-11-09）。
2. **期限切れ再開の飢餓**: OrgiastWaitDeadlineResume（`stalled-session-resume.mjs --overdue`、15分ごと）は1回2件まで。並び順の2番目のキーが夜間用の `ledger.sessions` を見ており、overdue の試行回数（`ledger.overdue`）が反映されない。そのため毎回同じ2件が選ばれ、7bbe3beb は2日間 `skip: 今回の件数上限` のままだった。修正は fix/overdue-resume-fairness（2026-11-11 時点で委譲中）。
3. **背景タスクはセッションと一緒に消える**: run_in_background の委譲やタイマーは、VSCode やセッションが終わると止まる（`stopped: previous session ended`）。再開は 2 に頼るしかない。

**Why:** 仕組みは揃って見えても、1段でも黙って失敗すると kim の「進捗どう？」が唯一の起動になる。
**How to apply:** 「自動で進む」と書く前に、①自分のセッションの transcript に `custom-title`【MM/DD/HH:MMまで】があるか、②`~/.claude/logs/stalled-session-resume.log` で自分の sessionId の `skip` が空になる回があるか、を実データで確認する。どちらかが無ければ「自動進行」と書かない。関連: [[feedback-declared-autoprogress-must-run-in-same-turn]]
