---
name: gas-gmail-attachment-via-dwd
description: Gmail MCPは添付を取れない。DWD(drive-auth.mjs + sheets-sa.json)でkim@をimpersonateすれば添付PDFを落とせる。keiri2@はGroupなので不可
metadata:
  node_type: memory
  type: reference
  originSessionId: 009374eb-9aab-45ad-bffc-690a68519d6e
  modified: 2026-10-02T08:40:14.901Z
---

Gmail MCP コネクタには**添付ファイルを取得する手段が無い**。請求書PDFなど本文に金額が書かれていない資料は、ここで調査が止まる。

**回避策（2026-09-18 実測で確立）**: 既存の DWD 資産を流用する。
- 認証: `C:\Users\uers\orgiast-main\tools\lib\drive-auth.mjs`（SA鍵 `C:\Users\uers\Downloads\CLAUDE.md配布\aujust-sales-automation\.gcp\sheets-sa.json` で DWD JWT）。`tools\gmail-search.mjs` も実装の参考になる
- scope は `https://www.googleapis.com/auth/gmail.readonly` だけで足りる
- 手順: `users.messages.get` → 添付の `attachmentId` → `users.messages.attachments.get` → base64url デコードして .pdf 保存 → Claude の **Read tool は PDF を直接読める**ので金額を抽出

**impersonate の可否**:
- `kim@orgiast.jp` … 可
- `seisaku-team@orgiast.jp` … 可
- `keiri2@orgiast.jp` … **不可（`unauthorized_client`）**。Google Group のエイリアスで実ユーザーではないため subject にできない。経理宛の請求書を探すときは kim@ 側の転送分を当たる

**keiri2@ 名義の送信も API では不可（2026-10-25 実測）**: `gmail.settings.basic` で seisaku-team@ / kim@ / nishi@ の `settings/sendAs` を列挙したが、**keiri2@orgiast.jp は sendAs に存在しない**（返るのは kim@*, nomuraisao@toho-kogyo.com, web23@(pending), kimkongyong@, nacci0713@, wiki@, kim@m-bank.co.jp, airb.osaka@ のみ）。よって DWD で誰かを impersonate して `From: keiri2@` を付けた送信・下書きは Gmail API に拒否される。楽楽請求宛ての過去の keiri2@ 送信（9/29・10/8）は人が Gmail 画面で送ったもの。keiri2@ 名義が必要な案件は、Claude が seisaku-team@ 名義で送るか、kim/木下さんが画面で送るかの二択を先に提示する。`tools/gmail-draft.mjs` も `--from` を持たず（from=--user 固定）添付非対応。

関連: [[project-craftfix-offset-ledger]] [[verify-large-google-sheets-read-truncates]]
