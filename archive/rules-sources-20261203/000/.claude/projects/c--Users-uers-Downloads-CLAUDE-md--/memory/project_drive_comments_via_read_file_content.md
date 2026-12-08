---
name: project-drive-comments-via-read_file_content
description: Google Drive の返信/コメント検出は list_comments ではなく read_file_content(includeComments:true) で可能
metadata: 
  node_type: memory
  type: project
  originSessionId: e2cbcaa7-19aa-4756-98ec-2a44b4ae5b20
  modified: 2026-09-08T03:56:20.189Z
---

Drive MCP コネクタ (`mcp__claude_ai_Google_Drive__*`) に `list_comments` という専用ツールは存在しないが、`read_file_content` に `includeComments: true` を渡すと `commentThreads`（`headPost.authorName`/`content`/`modifiedTime`、`status`: OPEN/RESOLVED 等）が返る。コメントが解決/削除されている場合は `Comment Anchors: No anchored comments` になる（アンカー消失＝解決の可能性はあるが誰が解決したかは分からない）。

**Why**: 秘書インボックス（`/secretary-fetch` 系タスク）の Phase B で Drive 由来アイテムの返信検出が長期間「list_comments 未提供のため不可」のまま放置されていた（`~/.claude/secretary-state/reply-rules.md` に100回以上「Drive は検出不能」の記録が残る）。2026-09-08 に `read_file_content(fileId, includeComments:true)` で実際にコメントスレッドが取得できることを確認した。

**How to apply**: 今後 Drive アイテムの Phase B 判定では、まず `read_file_content` を `includeComments:true` で呼び、返ってきた `commentThreads[].status` が `RESOLVED` かつ `headPost.authorName` が kim であれば返信済み扱いにする。`No anchored comments` は「未検出」であって「返信あり」ではないので status は変更しない。[[feedback_prove_necessity_before_asking_user]]
