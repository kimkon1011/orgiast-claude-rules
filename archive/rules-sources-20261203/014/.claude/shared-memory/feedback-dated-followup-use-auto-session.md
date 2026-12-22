---
count: 2
name: feedback-dated-followup-use-auto-session
description: 「○日以降に確認」系の後続作業を user に「その日に /session-start して」と手渡さない。このPCは auto-session が next-session.md を巡回するので、日付ガード付きで書けば無人で拾われる
metadata:
  type: feedback
---

日付付きの後続確認（例: 移設後3日間の動作確認）は、next-session.md に「【YYYY-MM-DD 以降に着手・それより前は着手しない】」と書くだけで、このPCの auto-session が拾う。user に「その日に /session-start で始めて」と頼むのは不要な手渡し。

**Why:** 2026-10-04 古川さん移管の 10/7 確認を「管理者 が 10/7 に /session-start」と案内 → handoff-regret-gate で指摘。auto-session は毎晩 next-session.md を読んで進めている（#1〜#21 実績）。
**How to apply:** 後続作業は日付ガード付きで next-session.md に書き、「次に 管理者 がすること: なし」とする。user の判断が要る段階（外部への送信前の文面確認など）だけ Discord 等で知らせる。関連: [[furukawa_project_retirement_handoff]]

## 索引の要約
- 日付付き後続確認はnext-session.mdに日付ガードで書けばauto-sessionが拾う。userに「その日に/session-start」を頼まない