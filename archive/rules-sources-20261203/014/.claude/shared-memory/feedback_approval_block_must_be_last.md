---
count: 2
name: feedback-approval-block-must-be-last
description: 【管理者 確認用の全文】は3行フッターの真上（最後の節）に置く。③・手間監査・恒久策はその前。管理者 は一番下だけ読む
metadata:
  node_type: memory
  type: feedback
  originSessionId: fc1b2031-b2c3-477d-8d96-7a6b2f0a04df
  modified: 2026-11-04T02:08:47.710Z
---

順番: 【最終まとめ】①②③ → 手間監査 / 恒久策 → **【管理者 確認用の全文】（文面・選択肢・URL 全文）** → 3行フッター（次に 管理者 がすること / この後の自動進行 / このセッション）。② の中に確認文を置いて、後ろに ③・手間監査・恒久策を続けてはいけない。

**Why:** 2026-11-04 管理者「【管理者 確認用の全文】を上まで探しに行くのが大変。一番下に一緒に入れるルールでは？」。ルールは元から「フッターの直前」だったが、next-action-gate は「フッター前40行以内に見出しがあれば可」で通しており、② の中に置いても止まらなかった。[[feedback_always_close_with_next_and_autopilot]]

**How to apply:** 承認・選択を求めるときは、② には「一番下の【管理者 確認用の全文】に答える」とだけ書き、全文は最後の節に1回だけ置く。ゲート強化 PR（コード NEXT-ACTION-APPROVAL-NOT-LAST、ブランチ fix/approval-block-last）で機械的にも止める。
