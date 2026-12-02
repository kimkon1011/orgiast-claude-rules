---
name: feedback-cross-seat-handoff-use-fleet-self-report
description: 別アカウントの席（seisaku-team@ 等）への引き継ぎは、fleet の自己申告アカウント（登録候補）で PC を特定し fleet-mail の note で届ける。fleet-pc-map に無い＝席不明と判断して kim に「/case-resume を打って」と手渡さない（2026-10-30）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5aa8c54a-cfae-41cb-a023-0b25aa4adc93
  modified: 2026-10-30T01:15:09.528Z
---

2026-10-29、C0039 を seisaku-team@ の Claude Code に引き継ぐとき、Claude は fleet-pc-map.json（Codex 用の対応表）だけを見て「seisaku-team@ の Claude Code がどの PC か記録が無い」と結論し、kim に「その席で /case-resume C0039 を打って」と手渡した。翌日、fleet-chase の SessionStart 表示に「登録候補（自己申告）: cafe015-PC seisaku-team@orgiast.jp / DESKTOP-BDOAK99 seisaku-team@orgiast.jp」が出ており、fleet-mail（kind note）で2台に引き継ぎ連絡を送れた（cafe015-PC に 10/30 01:10Z 配達）。

**Why:** fleet-pc-map の account は Codex の担当で、Claude Code の席とは別物（ファイル自身に注記あり）。Claude の席の情報は fleet の自己申告（登録候補）とビーコンにある。1か所の不在で「特定不能」と断定して手渡した。

**How to apply:**
- 別アカウントの席に何かを届けるときは、先に `node tools/fleet-chase.mjs --status` の「登録候補（自己申告）」と `node tools/fleet-status.mjs` を見て、アカウントが一致する PC を全部拾う
- 判断や実行を伴わない連絡は `fleet-mail --send --to <PC> --kind note` で届け、`--sent-status` の deliveredAt で配達を確かめる（自動実行させたいときだけ kind prompt）
- 案件は case-handoff の STATE と Drive の引き継ぎ書を正本にし、受け取り側は案件名を口にすれば hook が `/case-resume` を案内する。kim に「別の席で打って」と頼むのは、上の照会が全部空のときだけ

関連: [[feedback_kim_operates_all_seats]] [[feedback_case_handoff_false_bind_and_409_block]] [[feedback_handoff_regret_root_cause_every_time]]
