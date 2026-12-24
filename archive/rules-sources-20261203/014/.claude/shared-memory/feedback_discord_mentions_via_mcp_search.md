---
name: feedback-discord-mentions-via-mcp-search
description: kim へのDiscordメンション収集は MCP search_messages 1発で取る。Bot REST のチャンネル総なめは403だらけで「0件」と誤判定する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: e91aff29-de12-4c8a-a139-f9c7163ecf87
  modified: 2026-09-02T07:06:08.846Z
---

kim へのメンション収集は **`mcp__claude_ai_Discord__search_messages` に `query:"715210673642012733"`（kim の user_id）を渡す1リクエスト**で guild 横断に取る。`user_mode:true` は付けない（`DISCORD_USER_TOKEN` 未設定で必ず落ちる）。Bot REST で `/channels/{id}/messages` を総なめする方式は使わない。

未回答かどうかは **`get_channel` の `last_message_id` がそのメンションの message_id と一致するか**で1リクエスト判定できる。一致しない時だけ `list_messages` に `after:` を付けて差分を見る。

**Why:** Bot token は guild の 430ch 中ほとんどで `403 Missing Access` を返すため、総なめ方式だと「メンション0件＝異常なし」と書いてしまう。実際は27回の秘書巡回でそう報告し続けた裏で、**kim にしか押せない承認（外注請求書の支払可否・顧客見積の承認・応募者の採否）が最低6件たまっていた**（2026-09-02 実測）。社内の承認要求は Gmail ではなく Discord にしか流れないので、この経路が死ぬと構造的に見えなくなる。search は 403 のチャンネルも横断して hit する。

**How to apply:** 秘書 Phase A の Discord ブランチ、および「kim 宛に何か来ていないか」を見る全ての場面でこの1発を使う。取得結果を「0件＝異常なし」と書かない。関連 [[project_secretary_app]] / [[project_discord_mcp_connector]]。
