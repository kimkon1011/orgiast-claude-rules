---
name: feedback-invoice-mail-cc-keiri2
description: 請求書を送るメールは必ず CC に keiri2@orgiast.jp（経理）を入れる（kim 2026-11-27・全PC）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 282a5e03-cb8e-430c-85bb-b4ed213badb4
  modified: 2026-11-27T02:11:16.629Z
---

請求書を送るメール（件名に請求書、または請求書PDFを添付）は、必ず CC に keiri2@orgiast.jp を入れる。ブース営業メールなら satou@orgiast.jp も CC に入れる。

**Why:** 2026-11-27 FDL（270301FDL）の前金請求書の下書きに経理の CC が無く、kim が「ルール化して全PCに共有」と指示した。
**How to apply:** gmail-draft.mjs で請求書メールを作るときは `--cc keiri2@orgiast.jp` を付ける。PR（feat/invoice-cc-keiri2）がマージされた後は config/invoice-cc.json で自動付与され、CC が欠けた既存下書きの送信は invoice_cc_missing で止まる。CC は見積書・申込書だけのメールには付けない。関連: [[project-fdl-two-cases]]
