---
name: feedback-google-doc-body-edit-needs-docs-api
description: 既存 Google Doc の本文編集は Docs API 必須。Drive のメディア更新(text/plain 全置換)で代用すると往復のたびに空行が増え全角空白が半角化する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 68add6c0-404d-4e6a-89b1-8c93058f227b
  modified: 2026-10-04T06:44:04.792Z
---

**既存の Google Doc の本文を編集する手段が無いなら、本文は編集しない。**
Drive API の `files.update?uploadType=media`（text/plain 全置換）を代用にしてはいけない。

**Why:** 2026-10-04 実測。Doc → `export?mimeType=text/plain` → 再アップロード の往復で、
- **段落ごとに空行が増える**（正本50行 → 送信18行 → 読み戻し36行。畳んでも戻らない）
- **行頭の全角空白「　」が半角空白に変換される**（インデントが崩れる）
- ロールバックも同じ変換を通るので**原状復帰できない**（壊したまま戻せない）

本文の文字そのものは失われないが、体裁は確実に劣化する。しかも kim が自分で編集した Doc を
Claude が黙って劣化させることになるので実害が大きい。

**How to apply:**
- Doc 本文の編集が要るときは **Docs API (`documents.batchUpdate`)** を使う。
  SA でやるなら、対象 Doc に Drive Permissions で **writer を付与**すれば impersonate 不要で届く
  （DWD は drive スコープのみなので impersonate 経由だと `unauthorized_client`。[[feedback_sa_drive_dwd_pattern]]）。
- ただし **GCP プロジェクト側で Docs API が有効になっている必要がある**。
  `orgiast-purchasing`(925387258032) は **Docs API 無効** で、SA には `serviceusage` 権限も無いため
  API 有効化も自動ではできなかった（403 PERMISSION_DENIED）。有効化は console 操作が要る。
- Docs API が使えない状況では、**本文は触らず新規 Doc を作って差し替える**か、変更内容を別経路
  （チャット・依頼フォームの本文）で伝える。ファイル名の変更だけなら Drive MCP の `update_file`(title) で安全にできる。
- 比較・検証をするなら **空行を除いた行の並びで比較する**（export が空行を足すので素の diff は必ず不一致になる）。

関連: [[feedback_verify_with_real_data_before_declaring_done]]
