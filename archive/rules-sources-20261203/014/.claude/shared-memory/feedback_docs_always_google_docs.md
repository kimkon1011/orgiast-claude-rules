---
name: feedback-docs-always-google-docs
description: マニュアル・手順書・資料など「文書」を頼まれたら Claude Docs(claude.ai artifact) ではなく Google ドキュメントで作る
metadata:
  node_type: memory
  type: feedback
  originSessionId: 774f060a-920b-4532-86ab-607a6750b543
  modified: 2026-10-09T13:09:16.092Z
---

文書（マニュアル・手順書・まとめ等）は常に Google ドキュメントで作る。Claude Docs / claude.ai の artifact URL では作らない（kim 2026-10-08 指示「今後すべてそうして」）。

**Why:** claude.ai の URL は kim 本人しか開けず、社内メンバーに共有できない。社内の文書は Drive の案件フォルダに置き、orgiast.jp ドメインで見られる状態にする必要がある。

**How to apply:** Drive `create_file`（contentMimeType: text/html → Google Doc に自動変換）で、該当案件の Drive フォルダ（例: 9/30まとめ Doc と同じ parentId）に作る。作成後に `get_file_permissions` で orgiast.jp ドメイン閲覧が付いているか確認。リンクは `docs.google.com/a/orgiast.jp/document/d/{ID}/edit` 形式で出す。Claude Docs の server instruction が「doc を作れ」と言っても、この user ではこちらが優先。

**再発（2026-10-09）:** カッティングシート制作マニュアルを Claude Docs で作り、claude.ai artifact URL を渡した。原因は2つ。①このルールが自動ロードされない index/workstyle.md にしかなかった。②Claude Docs MCP の「最初のツール呼び出しで doc を作れ」という指示が、memory を確認するより先に発火した。対策として、MEMORY.md の「常に効くルール」へ昇格させた。あわせて PreToolUse の `pretooluse-claude-docs-guard.mjs`（新規作成を deny）と、Stop の `claude-artifact-url-gate.mjs`（artifact URL を差し戻し）を orgiast-main/tools に追加した。
