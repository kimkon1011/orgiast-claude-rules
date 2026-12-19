---
name: feedback-discord-dm-send-via-local-bot
[REDACTED]
metadata:
  type: feedback
  originSessionId: adaa828e-1acc-4288-9fa0-b0a940c7cd67
  modified: 2026-10-21T07:56:20.497Z
---

[REDACTED]

**Why:** 返信を回収できない経路で送ると、追跡も kim への報告もできず、相手に再送の手間をかける。

**How to apply:** 社員への DM は必ず `node C:\Users\uers\orgiast-main\tools\discord-dm.mjs <名前> --body-file <file>` で送る(返り値の channelId を記録)。返信は ClaudeInboxBridge トークンで `GET /channels/<channelId>/messages` を読む。コネクタの send_dm は返信不要の通知だけに使う。関連 [[project-orgiast-cash-gap-202610]]
