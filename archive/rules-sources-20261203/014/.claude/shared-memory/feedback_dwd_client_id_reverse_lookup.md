---
name: feedback-dwd-client-id-reverse-lookup
description: 用途不明の DWD Client ID(17桁数値)は、ローカルの SA key JSON の client_id フィールドで逆引きできる
metadata:
  type: feedback
  originSessionId: c0dc5756-f816-4c6f-a16d-c777c9e7fff5
  modified: 2026-08-30T16:05:16.819Z
---

Workspace Admin Console の「ドメイン全体の委任」に並ぶ Client ID は**サービスアカウントの `client_id`(=uniqueId)そのもの**。管理コンソールには友好的な名前が出ないので、GCP IAM 画面の SA 表示名や、社内で誰かが書いた「管理コンソール上の名前」列は SA の display name であって email とは限らない（今回は表示名 `drivecopy` に対し実体は `aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com`）。

**逆引き手順**: `grep -o '"client_id"[^,]*'` で全リポジトリの `*.json`(SA key ファイル)を検索し、対象の17桁数値と一致する `client_email`/`project_id` を見る。一致すれば、そのキーを import している`.ts`/`.gs` を `grep client_email相当の変数名 or SA_KEY_PATH` で辿ればどの機能が使っているか特定できる。gcloud CLI は今ログインしている SA のプロジェクトしか見えない（他プロジェクトの SA 一覧は権限が無いと引けない）ので、まずローカルのキーファイル走査が最短。

**Why:** 2026-08-31 の DWD 棚卸しセッションで、Workspace Admin 画面や gcloud だけでは「誰が使っているか」に到達できなかった。ローカルリポの `.gcp/*.json` を grep して初めて client_id が一致する SA を発見し、そこから import 元の `gmail-dwd.ts` のコメントに Client ID と scope が明記されているのを見つけて確定できた。

**How to apply:** 台帳(`project_cloud_ledger_sheet`)の「APIクライアント(DWD)」タブで「用途不明」の行が出たら、まず Admin Console のスクショではなく**ローカルの SA key JSON を全リポジトリで grep**する。1つのSA(1つのclient_id)が複数プロジェクトで使い回されている(同じ `GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON` 環境変数を複数リポがコピーして使う)のはこの会社では珍しくない → [[project_cloud_ledger_sheet]]
