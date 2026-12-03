---
name: project-secretary-calendar-chase
description: 秘書アプリ /secretary/book のカレンダー選択と、共有未了メンバーへの日次 Discord DM 催促ジョブ
metadata: 
  node_type: memory
  type: project
  originSessionId: 3131ddbc-59a9-4f07-aef9-73ab6e071532
  modified: 2026-09-17T11:12:47.080Z
---

秘書アプリ `/secretary/book`（c:/Users/uers/Downloads/secretary-pc）は 2026-09-17 に対象カレンダーの複数チェック対応にした。定義の正本は `config/calendars.json`（`lib/calendars.ts` と `scripts/refresh-calendar-cache.mjs` の両方が読む）。`required: true`（金・制作全般）はページ下部の「管理設定」で固定解除したときだけ外せる（API は `admin=1`）。

未共有カレンダーの追跡は `scripts/chase-calendar-share.mjs` + Windows タスク `OrgiastSecretaryCalendarChase`（毎日 10:00）。共有を検知したら自動停止して kim に DM、14 回で打ち切ってエスカレーション。状態は `~/.claude/secretary-state/calendar-chase.json`。

**Why:** 社外 Gmail カレンダーは DWD なりすましが効かず、本人が kim@orgiast.jp に共有する以外に経路がない（Claude 側から付与不可）。2026-09-17 に5名すべて取得可能になった（百瀬は社内 `m.kanau@orgiast.jp` へ切替、佐藤・古川は本人が共有）。なお `satou@orgiast.jp` `furukawa@orgiast.jp` はメールボックスとしては実在するがカレンダーとしては 404（実測）。

**How to apply:** メンバー追加は `config/calendars.json` に1行足すだけ（UI・取得・催促すべてに反映）。社内 orgiast.jp アカウントがあるなら個人 Gmail より優先する（共有依頼が不要になる）。

関連: [[feedback-max-automation-minimum-handoff]]
