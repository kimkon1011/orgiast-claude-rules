---
name: feedback-drive-mcp-permissions-incomplete
description: Drive MCP get_file_permissions は権限を全部返さない。共有範囲の判断は drive-hub-sync.mjs perms（Drive API 直叩き）で確認する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9f364223-a627-47b3-b98f-99b46da3df15
  modified: 2026-08-30T00:08:53.369Z
---

**Drive MCP `get_file_permissions` の返す権限一覧は不完全。** これを根拠に共有範囲を判断してはいけない。

`node ~/orgiast-claude-rules/scripts/drive-hub-sync.mjs perms <fileOrFolderId>` を使う
（Drive API `permissions.list` を `fields=permissions(id,type,role,domain,emailAddress,allowFileDiscovery,permissionDetails)`
で直叩きする。`GOOGLE_IMPERSONATE` で owner に切り替えられる）。

**Why:**
- 2026-08-28 実測（社内マニュアルフォルダ `1LMRI2jFpVG3WnDYlepgbOuyJ6ZBYzI8B`）:
  MCP は **3 件**（anyone / domain / owner）しか返さなかったが、Drive API では **8 件**あった。
  MCP に出てこなかった中に **`kim@orgiast.jp` の writer** と、**社外ドメインの個人 Gmail の writer**、
  サービスアカウント 2 件が含まれていた。
- この欠落のせいで「kim はこのフォルダの権限を持っていない」と誤って結論し、作業順序の理由づけを間違えた。
  セキュリティ判断でこれをやると「実は誰が読めるか」を取り違える。
- MCP は `allowFileDiscovery` も `permissionDetails.inherited` も返さない。
  「リンク限定公開」か「検索に載る公開」か、その権限がフォルダ継承か直付けかを区別できない。

**How to apply:**
- 「誰が読めるか」を答える前に `perms` で取り直す。MCP の出力だけで断定しない。
- 公開範囲を狭めるときは `unshare-anyone <id>`（既定 dry-run、`--apply` で実行、`type:anyone` 以外は触らない）。
- 締めたあとは**未認証 curl で実際に落とせないこと**まで確認する（権限一覧は結果の証拠にならない）。
  例: `curl -sL -o /dev/null -w "%{http_code} %{size_download}" "https://docs.google.com/document/d/<id>/export?format=txt"`
  → 公開時 `200` + 実サイズ / 締めたあと `401` + 数KB のログイン HTML。

関連: [[project-growi-manual-cli]] [[feedback-delivery-verify-real-render]] [[feedback-sa-drive-dwd-pattern]]
