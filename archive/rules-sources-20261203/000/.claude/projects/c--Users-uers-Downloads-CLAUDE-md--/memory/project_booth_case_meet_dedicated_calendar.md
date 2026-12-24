---
name: project_booth_case_meet_dedicated_calendar
description: ブース制作アプリの案件専用Meet置き場イベントは専用カレンダー（CASE_MEET_CALENDAR_ID）に隔離済み（2026-10-01）。primary に作らない
metadata:
  node_type: memory
  type: project
  originSessionId: 45cab412-7b5d-4d5b-9afe-b1ce57394ebd
  modified: 2026-10-01T04:53:10.381Z
---

ブース制作アプリ `src/CaseMeet.js` が作る「🎥 … 専用Meet」イベント（Meet URL を得るための置き場、予定ではない）は
2026-10-01 に kim の primary から専用カレンダーへ全件（33件）移動し、以後の新規作成先も専用カレンダーに固定した。

- 専用カレンダー: `🎥 案件専用Meet（予定ではありません）` / ID `c_d8115960898a15a60d66d5028b24a16f35acc59223ab7d163df8f8a4c1d2f4ac@group.calendar.google.com`
- スクリプトプロパティ `CASE_MEET_CALENDAR_ID` に保存済み。orgiast.jp ドメインに writer 共有、kim の一覧では非選択（selected:false）
- 関数: `CaseMeet_setupCalendar(opts)`（冪等）/ `CaseMeet_migrateToCalendar(opts)`（移動後に hangoutLink read-back、変わったら巻き戻し）。コマンドキュー経由で実行
- 移動しても Meet URL は変わらないことを実測（33件 failed 0）

**Why:** kim が「常設Meetが実予定と紛らわしい」と指摘（2026-10-01）。日付を1/1にまとめる案は Meet の 365日失効リスクがあるため不採用。
**How to apply:** 専用Meet が primary に出てきたらプロパティ消失を疑い `CaseMeet_setupCalendar` を再実行。関連 [[feedback_booth_drive_cmdqueue_enables_live_verify]] [[project_booth_master_integration]]
