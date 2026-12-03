---
name: reference-discord-bot-dm-with-attachment
description: "Bot DM に PDF/txt を添付する実測手順（Discord API multipart、日本語ファイル名は \"3.pdf\" に化けるので ASCII 名必須）。森あさみさん=Discord user 1101062205337776138。Slides の特定ページ PDF 化は MCP thumbnail(WIDTH2000_PX)→PIL"
metadata:
  node_type: memory
  type: reference
  originSessionId: c33f434c-37aa-453a-b119-a0406e5bda5f
  modified: 2026-10-26T08:16:51.424Z
---

2026-10-26 実測（スリーエーコンサルティング様 返信案を森あさみさんへ DM）:
- `tools/discord-dm.mjs` は本文のみ（添付非対応）。添付は Bot トークン（`resolveDiscordBotToken()` from notify-kim.mjs）で
  `POST /users/@me/channels {recipient_id}` → `POST /channels/{id}/messages` に FormData（`payload_json` + `files[i]`）で送れる。雛形: 当日 scratchpad の `send_dm_mori.mjs`。
- **日本語ファイル名は Discord 側で "3.pdf" / "8c80….txt" に化ける** → 添付名は ASCII（例 `3A-consulting_henshin-an.txt`）にする。
- 本文は 2000 字上限なので見出し境界で 1900 字分割、コードブロックで囲むと返信案のコピペが楽。kim への写しは `KIM_DISCORD_USER_ID` へ同内容。
- read-back は `GET /channels/{id}/messages?limit=N`（Bot で自分の DM チャンネルは読める。MCP read_dm はユーザートークン必須で不可）。
- 森あさみさん: orgiast サーバー nick「森あさ美」 username `cp_ii` user_id `1101062205337776138`（search_members "森" で出る。"mori" では出ない）。
- Google スライドの特定ページだけ PDF 化: `mcp__claude_ai_Google_Slides__read_slide_page_thumbnail`（WIDTH2000_PX）→ curl で PNG → `PIL` で `save_all=True` PDF（91MB の企画書テンプレでも数秒）。全体 export は容量超えで不可。
- 企画書テンプレート（余興企画）`1AvESZLtIcYXdUyf3W8CZnxermnWEkjgGVBfQoRBPwAg` のページ: 11 格付けチェック(g6c9720c882_0_4)、13 イントロドン(g3e4daa73b37_0_0)、14 クイズ100人に聞きました(g5c2968bdac_0_55)、23 社内○×クイズ(g5c2968bdac_0_112)。

関連: [[reference-discord-dm-body-unreadable-without-token]] [[discord-group-dm-read-via-uia]]
