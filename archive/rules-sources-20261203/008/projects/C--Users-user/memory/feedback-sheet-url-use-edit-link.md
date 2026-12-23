---
name: feedback-sheet-url-use-edit-link
description: スプレッドシート・ドキュメントは drive.google.com/file/d/…/view ではなく docs.google.com/spreadsheets/d/…/edit のURLで渡す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0d67a568-1352-4ae9-86e9-ad714dd623b7
  modified: 2026-11-12T11:11:14.939Z
---

Google スプレッドシート／ドキュメントを user に渡すときは、`https://docs.google.com/spreadsheets/d/<ID>/edit?gid=<シート>#gid=<シート>`（ドキュメントは `/document/d/<ID>/edit`）の編集URLを使う。`https://drive.google.com/file/d/<ID>/view` はプレビュー表示になり操作しにくい。

**Why:** 2026-11-12 佐藤さん指摘（クラレ案件 Best商談シート）。「これじゃあユーザーが開いても操作しにくい」。Drive URL 必須の Stop ゲートに合わせて /file/d/…/view に書き換えたのが原因。
**How to apply:** Workspace ファイルは docs.google.com の edit URL（authuser は #gid より前に `&authuser=` で付ける）。drive.google.com/file 形式は PDF・画像など非 Workspace ファイルだけ。ゲートが drive.google.com 形式を要求しても Workspace ファイルでは edit URL を優先する。関連: [[feedback-google-workspace-not-office-files]]

## 索引の要約
- drive.google.com/file/…/view は操作しにくい（2026-11-12 佐藤さん指摘・クラレ）
