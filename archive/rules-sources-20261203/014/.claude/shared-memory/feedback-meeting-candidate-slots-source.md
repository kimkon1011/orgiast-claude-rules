---
status: PROMOTE
count: 4
name: feedback-meeting-candidate-slots-source
description: 打合せ候補日時は毎回、AIがカレンダーから抽出するかカフェスタッフがリストアップして用意する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 14411e34-fc72-41a2-be99-2669bf299cea
  modified: 2026-07-29T11:18:05.449Z
---

面談・打合せの候補日時（管理者の空き）を相手に提示する必要が出たら、**毎回**次のどちらかで用意する：(1) AI（私）が 管理者@orgiast.jp カレンダーを直接見て空きを抽出、(2) カフェスタッフにリストアップを依頼。管理者本人に「空いてる日を教えて」と丸投げしない。

**Why:** 2026-07-29 管理者要望「AIにいれてもらうか、カフェスタッフのほうでリストアップしてください」「空き日時は毎回そうしてください」。M&A面談候補などで毎回管理者に空きを聞くのは手間。

**How to apply:** 候補が要る場面で Google Calendar `list_events`（calendarId=管理者@orgiast.jp）を見て、平日9:00–18:00で60分以上の空きを抽出→3枠程度を提示。出力が大きい時は start/end/summary だけ抽出して集計。手順書は Growi「/30 業務マニュアル/秘書チーム業務/金チーム個別マニュアル/打合せ日程調整マニュアル/管理者の打合せ候補日時リストアップ」（https://orgiast-manual.com/6a69b39293338103e5ae8f86 ／認証必須のためWebFetch不可、一次ソースはDrive 社内マニュアル_NotebookLM連携）。確定したら [[feedback-auto-add-meeting-url-to-calendar]] で主催管理者@orgiast.jpとしてカレンダー登録。関連 [[nf-minpaku-sale]]。
