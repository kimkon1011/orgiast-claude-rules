---
name: drive-mcp-cannot-overwrite-content
description: Google Drive MCP の update_file はタイトルと親フォルダしか変えられず本文を差し替えられない
metadata:
  type: reference
  count: 2
---

claude.ai の Google Drive コネクタ（`drivemcp.googleapis.com/mcp/v1`）の `update_file` は **メタデータ（title / parentId）専用**で、既存 Doc / Sheet の中身を差し替える機能が無い。`create_file` は新規作成のみ。

つまり **fileId と URL を保ったまま本文を書き換えることはできない**（2026-09-16 実測）。

やり方: `create_file` で新しい内容のファイルを作り、`read_file_content` で読み返し検証してから `trash_file` で旧ファイルをゴミ箱へ送る。**URL が変わる**ので、その URL を参照している場所（DB のカラム、他文書のリンク）も同時に更新すること。URL を絶対に変えられない場合は Docs/Sheets API か GAS を使う別経路が必要。関連: [[feedback-mcp-drop-use-headless-claude]]
