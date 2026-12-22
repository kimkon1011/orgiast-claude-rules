---
name: feedback-share-external-docs-at-creation
description: 先方に送る Google ドキュメントは作成と同時に「リンクを知っている全員=閲覧者」にしておく。共有可否を後から聞かない
metadata:
  node_type: memory
  type: feedback
  originSessionId: f296ee86-41f0-4417-b050-fd39126e2a6f
  modified: 2026-10-05T23:20:40.513Z
---

社外（顧客・取引先）に送る前提の Google ドキュメント／見積書／資料は、**作成した直後に「リンクを知っている全員が閲覧可(reader)」に設定**してから渡す。共有してよいかを後から聞かない（2026-10-06 kim「共有のやり取りは二度手間。今後は最初から誰でも見れるように」）。

**Why:** 送る前提の資料で「共有してOK？」の往復が毎回1回増える。kim にとって手間は最上位のコスト（[[feedback-minimize-user-work-absolute]]）。

**How to apply:**
- 経路: `node C:/Users/uers/Downloads/orgiast-claude-rules/scripts/drive-hub-sync.mjs share-anyone <fileId> reader`（DWD で kim@orgiast.jp として実行。Drive MCP の share_file は email 指定のみで anyone 不可）
- **必ず reader**。MCP create_file で作った Doc は既に anyone=writer になっていたことがある（2026-10-06 実測）。POST だけでは writer のまま下がらないので、コマンドは既存 anyone を指定 role に PATCH する。実行後の `after:` で `anyone/reader` を確認する
- 本文の差し替えはリンクを保ったまま `replace-html <docId> <file.html>` で可能（Docs コネクタが無くても新規作成しない）
- 先方に渡す URL は `/a/orgiast.jp/` を入れず `…/edit?usp=sharing`
- 社内専用・機密の資料は対象外（従来どおり共有しない／ドメイン共有）
