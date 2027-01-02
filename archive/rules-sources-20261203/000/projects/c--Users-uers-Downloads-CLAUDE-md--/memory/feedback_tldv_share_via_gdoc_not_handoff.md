---
name: feedback-tldv-share-via-gdoc-not-handoff
description: tl;dv 議事録を外部の人に見せたい時は、kim に共有設定を頼まず、AI ノートを Google ドキュメントにして相手の Gmail に共有する（API で完結し、権限の読み戻しもできる）
metadata:
  node_type: memory
  type: feedback
  originSessionId: edb4d88d-c037-41c4-81e0-321624c111b9
  modified: 2026-10-27T09:42:04.072Z
---

tl;dv の議事録を社外の人（外注デザイナーなど）に見せたい時は、kim に tl;dv の共有設定の切り替えを頼まない。Claude 側で次のように完結させる。

1. MCP の `get-meeting-notes` で AI ノートを取得する
2. Drive の `create_file`（text/markdown）で Google ドキュメントにする
3. `share_file` で相手のメールアドレスに reader 権限で共有する
4. `get_file_permissions` で権限を読み戻して確認する

tl;dv の録画リンクも併記してよいが、相手が開けるかどうかは外から確認できない。

**Why:** 2026-10-27、GridBeyond 様の議事録を山田さおりさんに渡すよう頼まれた。tl;dv には共有の API がなく、Grok Bot も GUI 専用だったため、最初は「kim が tl;dv で共有を切り替える」手順を手渡した。しかしその後、Google ドキュメント経由なら Claude だけで完結できると分かった。

**How to apply:** 「議事録を共有して」「tl;dv を外部に見せて」と言われたら、最初からこの経路で進める。関連: [[reference-perse-designer-yamada-saori]]
