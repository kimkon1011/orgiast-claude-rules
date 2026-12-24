---
name: reference-discord-deleted-user-shared-id
description: Discord の「Deleted User」ID 456226577798135808 は削除済みアカウント全員の共通IDで、個人の特定に使えない（労働審判の佐藤さん調査で判明）
metadata:
  node_type: memory
  type: reference
  originSessionId: 88e68dd9-49ae-42ba-a053-ec2445df36b2
  modified: 2026-11-21T13:18:09.097Z
---

Discord API で削除済みアカウントの投稿は author.id=456226577798135808 / username "Deleted User" になり、本文中のメンションも同じIDに置き換わる。複数人が同じ表示になる。

**Why:** 2026-10-28 の答弁書案（令和8年(労)第135号）は、この ID を佐藤健雄さん固有と誤解し「高橋が同じアカウントを使っていた」と推論していた。2026-11-21 の調査で、高橋・菅・タイミー増田も同じ ID に混ざっていると判明した。

**How to apply:** Deleted User の投稿者を特定するときは、他の人の「佐藤さん」等の呼びかけ（返信先 ref）、本人の名乗り、勤務体制（2025-09-25 以降、渋井は佐藤さんと澤田さんのみ）で1件ずつ判定する。Beeper（discordgo アカウント）では参加者が deleted_user_<固有hex> として区別される（佐藤さん＝deleted_user_bfbfe1f06165）。成果物は C:\Users\uers\rodo\discord-sato-conduct.md と Drive の Doc 1tEl-JPHLYuDXqeP01KgmUR3E-28Q_f9wOLX0boVABDc。
