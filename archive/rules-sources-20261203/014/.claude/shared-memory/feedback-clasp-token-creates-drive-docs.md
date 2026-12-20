---
status: PROMOTE
count: 6
name: feedback-clasp-token-creates-drive-docs
description: cr-PC で写真入り Google Doc を作るには ~/.clasprc.json の cr@ トークン（drive.file）で HTML を Drive API へ multipart 変換アップロードする
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7f668ae4-2e39-4d2d-9b2d-d9e6603e93d5
  modified: 2026-10-17T08:40:16.290Z
---

cr-PC の ~/.clasprc.json のリフレッシュトークンは cr@orgiast.jp・drive.file スコープを持つ。これで Drive API v3 に
`mimeType: application/vnd.google-apps.document` ＋ text/html 本文（画像は data:image/jpeg;base64 で埋め込み、800px 程度に縮小）を
multipart アップロードすると、写真入りの Google Doc ができる。cr@ 所有フォルダへの parents 指定も通る（2026-10-17 実測）。

**Why:** Drive コネクタの create_file では画像の base64 を本文に書く必要があり、トークンを大量に使う。Drive for desktop も入っていない。
**How to apply:** 書き戻しは export text/plain・text/html で img タグ数を数えて確認する。アクセストークンはスクラッチに一時保存し、終わったら消す。drive.file なので、アプリで作っていない既存ファイル（他人の写真など）はこの経路では読めない。

## 索引の要約
- cr@ drive.file で HTML を変換アップロード・既存の他人ファイルは読めない
