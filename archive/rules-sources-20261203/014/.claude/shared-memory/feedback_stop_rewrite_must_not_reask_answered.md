---
name: feedback-stop-rewrite-must-not-reask-answered
description: Stop ゲートの書き直しで同じ質問を出し直すと kim には「2回聞かれた」に見える。書き直し前に新着の回答を確かめ、出し直すなら同じ質問だと明記する
metadata:
  node_type: memory
  type: feedback
  originSessionId: f04d6d57-dd0a-4113-8e47-870ec5381a95
  modified: 2026-11-03T02:37:40.920Z
---

Stop ゲートに差し戻されて書き直すとき、②の確認事項に**前のメッセージと同じ質問**をそのまま出し直さない。kim は書き直しも新しいメッセージとして読むので、もう答えた（または答えている途中の）質問が再び届くと「さっき回答したよね？なぜ2回聞くの？」になる。

**Why:** 2026-11-03、ベンツ V220d の車検切れの件で「車検を受けましたか？」と聞いた。その後のゲートの書き直しで、同じ質問を新しい問いのような形で出し直した。kim は1回目に「受けてない」と答えていたので、2回聞かれたと受け取った。

**How to apply:**
- 書き直す前に、このターン中に届いた kim の新着メッセージ（mid-turn の割り込み）を確かめる。もう答えが来ていれば、その質問は②から外し、答えを反映して作業を先に進める。
- 答えがまだでも出し直す必要があるときは、質問の先頭に「（前のメッセージと同じ質問です。もう答えていれば不要です）」と書く。
- 機械化: `tools/lib/stop-retry-message.mjs` の差し戻し文にこの指示を入れた（テストは `tools/stop-gate-runner.test.mjs`）。
- 関連 [[feedback-handoff-regret-root-cause-every-time]]
