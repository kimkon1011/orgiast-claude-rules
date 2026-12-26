---
name: reference_discord_assistant_announce_channel
description: アシスタント全員向け業務連絡の Discord チャンネルID・投稿経路（Bot のみ可）と経営方針発表会の定例情報
metadata:
  node_type: memory
  type: reference
  originSessionId: 30cf1ab0-6d43-43e7-a1fe-54731cdffbf3
  modified: 2026-10-15T09:13:18.554Z
---

- アシスタント全員への業務連絡＝Discord guild `orgiast`(715211007307284530) の「【必読】アシスタント様業務連絡用」channel_id **1382593696163434606**。過去の全体連絡は @everyone / @here 付き。
- Discord コネクタ(claude.ai `Discord`, mcp-orgiast)は **Bot(clawd-connector) 投稿のみ**。user_mode は DISCORD_USER_TOKEN 未設定で失敗（2026-10-13 実測）。本文冒頭に「金です」と書いて名乗る。
- Bot の @here が実際に通知されるか（Mention Everyone 権限）は未確認（コネクタ応答に mention_everyone が出ない）。
- 経営方針発表会: 1・4・7・10月に開催、Meet は定例 `rxj-tayw-cpw`。kim カレンダーに定例シリーズ(vm2k7rohmgo0gg7r4mslfugtr4)あり。実開催日は都度ずれる（2026-07 は 7/6、2026-10 は 10/29 10:00）。
- 前日リマインドは claude.ai routine の run_once_at + Discord コネクタで予約できる（[[feedback_never_handoff_doable_work]]）。
