---
name: reference-drive-ocr-no-heic
description: Drive API の OCR コピー（files.copy→Googleドキュメント）は image/heic 非対応で HTTP 400。検索条件で除外する
metadata:
  node_type: memory
  type: reference
  originSessionId: 40e28f3e-5d97-4cc3-a638-d6464c3f202f
  modified: 2026-11-22T00:21:08.229Z
---

Drive API で画像/PDF を `files/{id}/copy?ocrLanguage=ja`（mimeType=google-apps.document）して OCR する方式は、iPhone 写真の `image/heic` を受け付けず `HTTP 400` を返す（2026-11-22 kim-PC 実測、共有写真51件すべて）。対応形式は Googleドキュメント・PDF・JPEG・PNG・GIF・BMP・WebP に絞って検索する。

**Why:** deadline-watch が HEIC の失敗待ちで全体時間を使い切り、LINE/Discord を4回連続で読み損ねた（PR#2562 で修正）。Google エラー本文を捨てていたため原因が見えなかった。
**How to apply:** Drive OCR を使うツールは `mimeType contains 'image/'` を使わず許可リストにし、重いソースは軽いソースの後に回す。関連 [[feedback_concurrent_sessions_share_worktree]]
