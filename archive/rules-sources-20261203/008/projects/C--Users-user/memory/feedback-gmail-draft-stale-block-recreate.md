---
name: feedback-gmail-draft-stale-block-recreate
description: gmail-draft --send は CC 宛てに後から別件メールを送っただけでも「古い下書き」で block。同文で下書きを作り直せば通る
metadata:
  node_type: memory
  type: feedback
  originSessionId: 56fd38d0-2ffb-4752-b540-bd84033a5513
  modified: 2026-11-16T05:06:25.272Z
---

gmail-draft.mjs --send は、下書きの最終保存より後に宛先・CC の誰かへ別のメールを送っていると、用件が違っても consistency_block「古い下書き」で止まる（2026-11-16 梅華会アンケート。CC の並木企画あてに別件の見積メールを送っていた）。

**Why:** 下書きを作ってから承認までに日が空くと、同じ相手へ別件を送っただけで止まり、送信が遅れる。
**How to apply:** 用件が別なら、同じ本文ファイルで下書きを作り直す（新しい threadId で send-context-check を実行してから --send）。古い下書きは削除の許可を得るまで残す。prefilled フォームの entry 番号が「金額」として warn になるのは無視してよい。send-context-check の承認マーカーは時間が経つと切れるので、送る直前に実行し直す（[[feedback-send-context-check-target-thread-id]]）。

## 索引の要約
- CC 宛ての別件送信でも止まる・同文で再作成（2026-11-16 梅華会）
