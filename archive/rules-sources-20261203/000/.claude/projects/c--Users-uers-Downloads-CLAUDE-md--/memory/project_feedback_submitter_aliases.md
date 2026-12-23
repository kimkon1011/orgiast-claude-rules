---
name: project-feedback-submitter-aliases
description: 不具合・要望の完了DMが未達になる時は提出者の識別子（ログインメール等）を config/feedback-submitter-aliases.json に足す
metadata:
  node_type: memory
  type: project
  originSessionId: 7004a2b8-1903-40f7-b7d2-78d555cdf392
  modified: 2026-11-23T10:18:55.044Z
---

完了DM（tools/feedback-done-notify.mjs）は submitter_discord_id → 別名表 `config/feedback-submitter-aliases.json`（完全一致）→ Discord 名簿の名前一致の順で宛先を決める（2026-11-23 PR#2639）。
アプリごとに提出者の値が違う: 購買部=ログインメール（mikako19800905@gmail.com=茂木美香子、Drive 所有者で特定）、aujust=ユーザー名や「オージャスト百瀬」。

**Why:** 名簿の名前一致しかなく、日次巡回が「DM未達5件」を毎日出し続けた。
**How to apply:** 未達が出たら `feedback-done-notify.mjs --dry --recipient-only` で message_id を出し、Discord MCP search_members（username 前方一致・漢字姓も可）で ID を確定して別名表に追記する。倉庫アプリ（cr568/warehouse-app）は kimkon1011 に閲覧権限が無く Issue 化できない（招待待ち）。[[feedback-prove-necessity-before-asking-user]]
