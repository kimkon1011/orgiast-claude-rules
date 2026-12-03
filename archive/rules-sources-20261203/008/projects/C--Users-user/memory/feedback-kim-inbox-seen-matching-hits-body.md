---
name: feedback-kim-inbox-seen-matching-hits-body
description: kim-inbox --seen-matching は本文の部分一致。旧IDを本文に書いた訂正項目まで seen になる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8b0a98fc-21fa-4ce9-aa7e-08f1f34ae9e5
  modified: 2026-11-24T21:21:28.447Z
---

`kim-inbox.mjs --seen-matching <語>` は項目本文の部分一致で既読化する。訂正項目の本文に旧項目の ID を書いてから旧 ID で --seen-matching すると、新しい訂正項目のほうが seen になる（2026-11-25 ki-20261124212029-1630 で発生）。reopen コマンドは無い。

**Why:** 訂正の通知が kim に表示されなくなる。

[REDACTED]

## 索引の要約
- 旧IDを書いた訂正項目まで既読になる（2026-11-25）
