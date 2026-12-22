---
name: feedback-discord-dm-send-via-local-bot
description: 社員への DM は tools/discord-dm.mjs(ClaudeInboxBridge)で送る。claude.ai Discord MCP の send_dm は別Botで、返信を後から読めない(403 / read_dm は user token 必須)
metadata:
  type: feedback
  originSessionId: adaa828e-1acc-4288-9fa0-b0a940c7cd67
  modified: 2026-10-21T07:56:20.497Z
---

2026-10-14 に木下さんへ claude.ai Discord コネクタの send_dm で調査依頼を送ったところ、10/21 に返信確認しようとして読めなかった。コネクタの Bot はローカルの ClaudeInboxBridge と別物で、そのDMチャンネルはローカルトークンで GET すると 403 Missing Access。コネクタの read_dm は DISCORD_USER_TOKEN 未設定で失敗する。

**Why:** 返信を回収できない経路で送ると、追跡も kim への報告もできず、相手に再送の手間をかける。

**How to apply:** 社員への DM は必ず `node C:\Users\uers\orgiast-main\tools\discord-dm.mjs <名前> --body-file <file>` で送る(返り値の channelId を記録)。返信は ClaudeInboxBridge トークンで `GET /channels/<channelId>/messages` を読む。コネクタの send_dm は返信不要の通知だけに使う。関連 [[project-orgiast-cash-gap-202610]]
