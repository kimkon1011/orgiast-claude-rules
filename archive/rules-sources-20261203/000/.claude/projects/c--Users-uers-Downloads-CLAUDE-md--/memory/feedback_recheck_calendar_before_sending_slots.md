---
name: feedback-recheck-calendar-before-sending-slots
description: 日程候補入りの下書きは、送信承認を求める直前に kim@・seisaku-team@ 両方のカレンダーを再照合する
metadata:
  node_type: memory
  type: feedback
  originSessionId: e5c18eb9-17d1-452b-99bc-4aea16101c64
  modified: 2026-11-25T05:13:23.768Z
---

日程候補を書いた下書きは、作ってから承認までの間に予定が入って枠が重なる。2026-11-25、中野様宛の下書き（同じ日の 11:38 作成）の 12/9 13:00 枠に、12:49 に「ラハイナ」が入っていた。同じスレッドには古い版の下書きも2通重複していた。

**Why:** 重なった枠のまま送ると、社外の方へ再度の取り下げ連絡が必要になる（この相手には 11/17 に取り下げの実例あり）。

**How to apply:** 承認依頼を出す前と送信直前に、両方のアカウントで候補日の list_events を実行し、重なる枠は差し替える。同じスレッドに古い下書きがあれば一覧にして、削除の許可を承認依頼に含める。関連: [[feedback_show_sent_content_in_chat]]
