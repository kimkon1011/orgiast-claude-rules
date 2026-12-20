---
name: feedback-discord-dm-autoreply-via-beeper
description: Discord の個人DM・グループDMへの kim 代理返信は Beeper 経由で自動送信、先頭に【AI自動返信】、送信内容と判断待ちは Bot から kim へリンク付き DM
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6b6a21b8-fe6c-432f-a031-19046e3a634d
  modified: 2026-11-12T04:03:18.565Z
---

Discord の kim 宛メッセージは、サーバー・個人DM・グループDMのすべてに自動で返信する。DM・グループDMは Beeper Desktop API（Discord アカウント discordgo.715210673642012733）で送る。UI Automation（discord-dm-drafts / discord-post.ps1）は使わない。返信本文の先頭には必ず【AI自動返信】を付ける。送った返信（本文とリンク）と、判断できないもの（リンク付き）は、Bot から金功勇へ Discord DM で送る。返信の修正は kim が Discord で直接行う。

**Why:** 2026-11-12 kim 指示。Bot は個人DM・グループDMを読めず、UIA 方式は返信案を作るだけで送らなかった。そのため白石さん・浅沼さんの DM が2時間以上放置された。UIA には 11/11 の誤送信事故もある。

**How to apply:** Discord DM への返信・自動化を設計するときは、Beeper を経路の第一候補にする。DM の例外は組織指示16の「Discord 自動返信の2種（判断待ち・代理返信）」だけ。それ以外の kim への通知は kim-inbox に積む。LINE・WhatsApp など Discord 以外のサービスには自動送信しない。関連: [[feedback-show-sent-content-in-chat]]
