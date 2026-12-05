---
name: feedback-dwd-client-id-reverse-lookup
[REDACTED]
metadata:
  type: feedback
  originSessionId: c0dc5756-f816-4c6f-a16d-c777c9e7fff5
  modified: 2026-08-30T16:05:16.819Z
---

Workspace Admin Console の「ドメイン全体の委任」に並ぶ Client ID は**サービスアカウントの `client_id`(=uniqueId)そのもの**。管理コンソールには友好的な名前が出ないので、GCP IAM 画面の SA 表示名や、社内で誰かが書いた「管理コンソール上の名前」列は SA の display name であって email とは限らない（今回は表示名 `drivecopy` に対し実体は `aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com`）。

[REDACTED]

**Why:** 2026-08-31 の DWD 棚卸しセッションで、Workspace Admin 画面や gcloud だけでは「誰が使っているか」に到達できなかった。ローカルリポの `.gcp/*.json` を grep して初めて client_id が一致する SA を発見し、そこから import 元の `gmail-dwd.ts` のコメントに Client ID と scope が明記されているのを見つけて確定できた。

[REDACTED]
