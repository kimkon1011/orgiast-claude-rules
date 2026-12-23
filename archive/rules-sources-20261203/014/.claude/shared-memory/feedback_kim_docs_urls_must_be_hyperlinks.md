---
name: feedback-kim-docs-urls-must-be-hyperlinks
description: kim 2026-09-09「URLがリンク化されていないのも手間。ワンクリックで開けるように」— Drive MCP create_file(text/plain→Doc変換)はURLをリンク化しない。kim向けDocは Docs API(hyperlink)か Claude Docs で作る
metadata:
  type: feedback
---

**事象**: 「AI API オートチャージ設定手順」Doc を Drive MCP `create_file`(contentMimeType text/plain) で作ったら、本文の https://… が**プレーンテキストのまま**で、kim がコピペして開く手間が発生。kim: 「URLのところ、リンク化されていないのも手間。ワンクリックで開けるようにしてほしい」。

**Why:** text/plain→Google Doc 変換はオートリンクしない。手渡し文書の URL は1クリックで開けなければ [[feedback-handoff-must-be-one-click]] 違反。

**How to apply:** kim が読む文書は ①Claude Docs(docs connector) か ②Docs API で `textStyle.link` を付けて作る(`tools/gdoc-publish.mjs`・2026-09 Codex 実装)。Drive MCP text/plain 直投は使わない。作成後 read-back で link 有無を確認。
関連: [[feedback-file-reference-always-link]] [[feedback-autocharge-on-claude-monitors]]

**実測で確定した最短手(2026-09-26)**: Docs API は kim の GCP で無効(403・有効化権限も無い)ため `gdoc-publish.mjs`(PR #580)は使えない。**Drive MCP `create_file` に `contentMimeType: text/html` で `<a href>` を渡すと Doc 変換でリンクが保持される**。kim 向け Doc はこれで作る(text/plain は禁止)。
