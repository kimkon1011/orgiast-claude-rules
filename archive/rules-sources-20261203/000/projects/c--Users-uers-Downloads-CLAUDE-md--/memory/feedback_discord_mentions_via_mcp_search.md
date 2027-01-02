---
name: feedback-discord-mentions-via-mcp-search
description: kim へのDiscordメンション収集は MCP search_messages 1発で取る。Bot REST のチャンネル総なめは403だらけで「0件」と誤判定する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: e91aff29-de12-4c8a-a139-f9c7163ecf87
  modified: 2026-09-02T07:06:08.846Z
---

[REDACTED]

未回答かどうかは **`get_channel` の `last_message_id` がそのメンションの message_id と一致するか**で1リクエスト判定できる。一致しない時だけ `list_messages` に `after:` を付けて差分を見る。

[REDACTED]

**How to apply:** 秘書 Phase A の Discord ブランチ、および「kim 宛に何か来ていないか」を見る全ての場面でこの1発を使う。取得結果を「0件＝異常なし」と書かない。関連 [[project_secretary_app]] / [[project_discord_mcp_connector]]。
