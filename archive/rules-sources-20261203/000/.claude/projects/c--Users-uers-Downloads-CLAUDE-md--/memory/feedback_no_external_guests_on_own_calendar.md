---
name: feedback_no_external_guests_on_own_calendar
description: 自社カレンダー予定に社外の人を招待者として入れない（説明欄に社内資料リンクを貼るため）。社員への指示・自動返信でも禁止。お客様には会議URLをメール本文で案内
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3baf264b-f2ea-411f-861c-fbaba9be27ea
  modified: 2026-11-17T02:44:04.694Z
---

自社（orgiast.jp）の Google カレンダー予定に、お客様・取引先など社外の人を招待者として入れない。社員に「お客様をカレンダー招待に追加して」と指示するのも禁止（自動返信を含む）。お客様には日時と会議URLをメール本文で案内する。

**Why:** kim 2026-11-12 指示、2026-11-17 再指示。予定の説明欄に社内資料のリンクを貼るため。11/12 に calendar-external-guest-gate を作ったが PR を出さずブランチに放置し、11/17 に自動返信が佐藤さんへ「丸山様をカレンダー招待に追加」と指示した。

**How to apply:** 日程確定時は社内の招待者だけ入れ、社外へは gmail-draft の本文で URL 案内。ゲートやルールを作ったら PR→main 取込→配布まで確認してから「対応済み」と言う（ブランチ止まりは未対応）。[[feedback_meet_url_in_mail_body]]
