---
name: feedback-discord-mcp-no-destructive-tools
description: clawd-connector Bot は Administrator 権限を持つため、MCP server には destructive tool を絶対に追加しない。kick/ban/delete_channel/delete_message/server settings 変更系は実装禁止
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f067d7fe-76cf-41f7-b695-dfa22d267588
---

`discord-mcp-connector` の Bot (`clawd-connector`) は orgiast guild で **Administrator 権限** を持つ (300+ private channel への一括アクセスのため、2026-06-05 から)。

**ルール**: MCP server (`c:\Users\uers\Downloads\CLAUDE.md配布\discord-mcp-connector\lib\tools\`) に以下の destructive tool を **絶対に追加しない**:

- `kick_member` / `ban_member` / `unban_member`
- `delete_channel` / `create_channel` (チャンネル削除・作成)
- `delete_message` / `bulk_delete_messages`
- `delete_role` / `modify_role_permissions`
- `delete_category`
- `update_guild_settings` (サーバー名/icon/モデレーション設定変更)
- その他 Administrator でないと実行できない一切の操作

**Why:** Bot Token は Vercel env に安全に保管されているが、漏洩時の blast radius を tool 単位で制限する設計。MCP server 経由でしか Discord API は呼べないので、tool に無い操作は Claude 経由では実行不可能 = 自然な safety boundary になっている。Administrator 権限自体は read 系を一括許可するためだけの設計判断。

**How to apply:** 
- 新規 tool 追加依頼 (`add_*`, `delete_*`, `kick_*`, `ban_*` 等) が来たら、上記リストに該当するか判定 → 該当なら却下 (kim に「Administrator 権限の前提が崩れるので別 Bot を立てる必要がある」と説明)
- read / send_message / reply_message / add_reaction / upload_attachment など **非破壊的な操作** は追加 OK
- 例外: kim が明示的に「これは追加してほしい」と承認した場合のみ追加可。その場合 memory に追加日と承認文を記録

**漏洩時の復旧手順:**
1. https://discord.com/developers/applications/1511684767546871818/bot で「Reset Token」
2. `vercel env rm DISCORD_BOT_TOKEN production` → `vercel env add DISCORD_BOT_TOKEN production` (新 token)
3. `vercel --prod` で再デプロイ
4. 漏洩経路を特定 (Vercel env / GitHub / log)
