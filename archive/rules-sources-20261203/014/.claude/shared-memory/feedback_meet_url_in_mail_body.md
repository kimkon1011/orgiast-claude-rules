---
name: feedback-meet-url-in-mail-body
description: 打ち合わせ確定の返信メールには Meet URL（と電話参加番号）を本文に直接書く。「カレンダー招待を送りました」だけにしない
metadata:
  node_type: memory
  type: feedback
  originSessionId: b3486c0e-fe34-4f13-a129-6e5df28a5978
  modified: 2026-10-27T01:48:31.792Z
---

日程確定の返信メール（外部宛）は、本文に【日時】【形式】【URL】を書く。電話参加の番号・PIN は書かない（2026-10-27 kim「電話で参加は不要」）。全社ルール化済み: ONBOARDING「日程が決まったら」3番（orgiast-claude-rules PR #1176）。カレンダー招待を送っていても「招待をご確認ください」だけで済ませない。

**Why:** 2026-10-27 kim 指示「meetのurlは本文にいれるようにして」（アサヒグループ食品様 学会協賛ナビ打ち合わせの返信下書きが URL なしだった）。先方は招待メールを見落とす・社内システムで招待が届かないことがある。

**How to apply:** 日程確定の返信を作るとき、カレンダーの予定から conferenceUrl を取得し本文に入れる。下書きは gmail-draft.mjs（スレッドの持ち主アカウントで --thread-id 指定）。関連: [[feedback-show-sent-content-in-chat]]
