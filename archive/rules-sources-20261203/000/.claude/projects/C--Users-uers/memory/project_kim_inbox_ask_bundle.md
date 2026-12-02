---
name: project_kim_inbox_ask_bundle
description: kim-inbox open ask 1263件を相手/PR/プロジェクト単位で束ね・お知らせを info 化する実装が Codex 保留中（11/21 0:00 以降に再実行）
metadata:
  node_type: memory
  type: project
  originSessionId: c5ce4014-d60f-4c39-9255-2c90f001e7e0
  modified: 2026-11-19T22:47:58.760Z
---

2026-11-20 07時（無人セッション c5ce4014）: open ask 1263 / info 5206。既存 `kim-inbox.mjs --dedupe-existing --dry` は本文一致のみで 343件減（6469→6126）にとどまる。相手・PR・プロジェクト単位の束ね（bundleKey / inferBundleKey）、お知らせ系の info 化（isNoticeOnly）、`--bundle-existing [--dry|--apply]` を Codex に指示済み。

- 指示書: C:/Users/uers/codex-briefs/kim-inbox-ask-bundle-20261120.md（完了条件入り）
- worktree: C:/Users/uers/.claude/worktrees/kim-inbox-ask-bundle（ブランチ fix/kim-inbox-ask-bundle-20261120、11/20 の origin/main から作成、未変更）
- codex-do は unattended_budget で exit 75、retryAt 2026-11-21 0:00 JST。再開: `node C:/Users/uers/.claude/nightly-repo/tools/codex-do.mjs --prompt-file <指示書> --cwd <worktree> --origin unattended --timeout 1800`

**Why:** 無人セッションの next-session.md 編集が権限で拒否され、引き継ぎをここに残した。
**How to apply:** 11/21 0:00 以降の夜間・無人セッションで上を実行 → 差分レビュー → Windows で node --test → 実台帳コピーで dry 件数 → PR。実台帳への --apply とマージは kim 承認待ち。着地したらこのメモを削除提案する。関連: [[project_deadline_watch_kim_inbox_bloat]]
