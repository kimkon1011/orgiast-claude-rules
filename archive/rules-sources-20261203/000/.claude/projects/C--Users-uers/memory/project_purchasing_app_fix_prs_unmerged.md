---
name: project_purchasing_app_fix_prs_unmerged
description: "購買部アプリの社員報告不具合4件は修正PR作成済みで7週間未マージ。#35#38#39はマージ承認待ち、#30は衝突解消をCodexへ"
metadata:
  node_type: memory
  type: project
  originSessionId: d6cfe291-ab21-4571-87b9-929592197599
  modified: 2026-11-30T04:21:59.444Z
---

2026-11-30 確認: kimkon1011/purchasing-management-app の Open 不具合 #31 #33 #34 #36 は、修正PR #39 #30 #35 #38 が 10/8〜10/11 に作成済みのまま未マージ。#35 #38 #39 は CI全緑・CLEAN → 本番マージ可否を kim-inbox ask ki-20261130042105-470a に積んだ。#30（シフト表）は main と衝突・CI1本失敗 → 指示書 Downloads/codex-briefs/purchasing-pr30-rebase.md を Codex 回復後（11/30 16:18 以降）に codex-do。

**Why:** 修正済みなのに社員の画面では不具合が出続けている。新しい修正を作る前にマージ待ちPRを疑う。
**How to apply:** ask に「はい」なら pr-merge（merge commit 方式、squash だと Vercel がブロック）で順にマージ→本番で確認→Issue を閉じる。同じ不具合の新規修正PRは作らない。
