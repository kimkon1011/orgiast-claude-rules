---
name: reference-kim-task-calendar
description: 金さんの非表示カレンダー「タスク」のIDと振り分けルール、DWDでcalendarListを書けない制約
metadata:
  node_type: memory
  type: reference
  originSessionId: aef7089c-4607-4f87-82c3-a34517c16e7e
  modified: 2026-11-25T07:47:46.863Z
---

- AI・求人・学会の予定の置き場は kim@orgiast.jp の「タスク」カレンダー `orgiast.jp_qqukp0gg2l94o501uhugn0i63s@group.calendar.google.com`（2026-11-25 kim 指示で365件を移動。金さんの画面では非表示 = calendarList selected なし）。
- 振り分けと案件名必須は tools/lib/calendar-shared.mjs の routeCalendar / withCaseLabel（PR #2737 マージ済み）。中途面談・M:・WEB会議URLありは「金」（primary）。新卒面談は金さんが出ないので「タスク」。schedule-autopilot の「金さんが自分でやる時間の枠」は primary。
- DWD のサービスアカウントには calendar / calendar.calendarlist スコープが無く、calendarList の PATCH（表示オン・オフ）は 401 unauthorized_client。読み取りは calendar.readonly で可。予定の移動・更新は calendar.events で可。
- 期限台帳の予定（deadline-watch）もこのカレンダーへ書く。ローカル設定は ~/.claude/deadline-watch/config.json の calendar.calendarId。
