---
name: feedback-kim-inbox-check-achieved-not-auto-closable
description: kim-inbox の「✅ check 達成」ask は --auto-close でも --sweep-nonquestions でも閉じない
metadata:
  node_type: memory
  type: feedback
  originSessionId: cf99837f-ed5c-425e-8eb8-ea9e348d5868
  modified: 2026-11-24T08:34:59.803Z
---

[REDACTED]

**Why:** 引き継ぎに「--auto-close で閉じられるか」と書かれ、実装を読むまで別機能と分からなかった（2026-11-24 無人席）。

**How to apply:** 22件は1件ずつ kim の操作が済んだかを照会し、済みなら `--drop <id> <理由>` で閉じる。一括で閉じたいなら sweep 条件の改修を Codex へ委譲する。無人席では直接ツール8回で Bash が止まるので、照会は cheap-code／Codex にまとめて渡す。

[REDACTED]

## 索引の要約
- --auto-close は Gmail 専用・「kim がすること」入りは sweep 対象外（2026-11-24）
