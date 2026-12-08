---
name: feedback-show-final-draft-with-url-before-approval
description: 社外メールの承認依頼は Meet URL 等の差し込み値を確定させた最終本文で出す（プレースホルダのまま承認を取ると送信ゲートで止まり再承認になる）
metadata:
  node_type: memory
  type: feedback
  originSessionId: d9f4b1f8-64dd-403c-987d-650fc0acec63
  modified: 2026-11-26T03:05:22.525Z
---

社外メールの承認を kim に求める前に、Meet URL・日時・金額などの差し込み値を先に確定させ（社内予定を作って Meet URL を取る等）、**送る本文そのもの**を全文提示する。「（Meet URL を送信前に入れます）」のようなプレースホルダで承認を取ると、gmail-draft.mjs --send の承認照合ゲートが「本文が承認前の発言に無い」で止め、kim に2回目の承認を頼むことになる。

**Why:** 2026-11-26 Wiaas 中西様への打合せ返信で、プレースホルダ版で「送って」をもらった後に URL を差し込み、送信ゲートで停止 → 18:00 打合せ直前に再承認が必要になった。
**How to apply:** 承認依頼の前に calendar create_event（addGoogleMeetUrl, 社外は招待しない）→ 下書き作成 → send-context-check まで済ませ、その最終本文を【kim 確認用の全文】に載せる。関連: [[feedback-send-approval-show-full-body-in-chat]]
