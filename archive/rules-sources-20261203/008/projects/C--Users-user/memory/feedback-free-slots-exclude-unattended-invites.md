---
name: feedback-free-slots-exclude-unattended-invites
description: 金・佐藤の空き日程は calendar-free-slots の結果をそのまま使わない。未返答の招待と他スタッフの現場を除いて数え直す（2026-11-17 BIGT）
metadata:
  node_type: memory
  type: feedback
  originSessionId: f7033944-c971-4360-85c2-a121235bf4c0
  modified: 2026-11-17T07:14:10.643Z
---

calendar-free-slots.mjs（と Calendar の suggest_time）は、kim@ と seisaku-team@ の全予定を「埋まり」と数える。seisaku-team@ は共有カレンダーで、他スタッフの現場（例：名古屋 EV JAPAN の設営〜撤去、毎日 8:00〜20:00）や、kim が未返答（needsAction）の招待が大量に入っているため、空きが4枠しか出なかった。kim に「なんで追加してほしいって言った日程が追加されていないの？」と指摘された。

**Why:** 実際には出ない予定まで埋まりとして数えると、候補日が極端に少なくなり、お客様との日程調整がやり直しになる。
**How to apply:** 候補日は list_events で両カレンダーを読み、次の予定だけを埋まりとして数え直す。kim は organizer または accepted の予定、それに出席がわかっている招待（訪問・【調整不可】）。seisaku-team は他スタッフの現場を除く。祝日・移動日（フライト・訪問前後の移動）は注記する。数え方を報告に書く。[[feedback-calendar-naming-rules]]

## 索引の要約
- calendar-free-slots は全予定を埋まり扱いで候補が激減（2026-11-17 BIGT 指摘）
