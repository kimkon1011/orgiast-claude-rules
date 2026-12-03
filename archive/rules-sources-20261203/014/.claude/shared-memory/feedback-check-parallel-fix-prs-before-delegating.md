---
status: PROMOTE
count: 9
name: feedback-check-parallel-fix-prs-before-delegating
description: rules repo の不具合修正は委譲前に同じファイルの直近マージ/オープン PR を確認する（別セッションが並行で同じ修正を着地させていた）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 72efee58-b4b4-4982-8ce8-4ec938830ed3
  modified: 2026-11-10T04:38:32.004Z
---

2026-11-09〜10、クローズ台帳の再開失効を PR #1797 で直している間に、別セッションが同じ根本修正を #1792/#1801 として main に着地させていた。結果 #1797 は DIRTY になり、Codex 枠切れの中で衝突解消に約1日かかった（最終的に差分は付随修正だけ）。

**Why:** rules repo（orgiast-claude-rules）は全PC・複数セッションが同じ tools/*.mjs を毎日直しており、管理者 の同じ指摘が複数席で同時に処理される。

**How to apply:** 実装を委譲する前に `gh pr list --repo kimkon1011/orgiast-claude-rules --state all --search "<ファイル名>" --limit 10` と `git log origin/main -5 -- <ファイル>` で並行修正を確認し、既にあれば差分だけを指示書にする。gemini-cli フォールバックは120秒で切れてマージを途中で残すので、委譲後は worktree の `git status` で UU を確認し `git merge --abort` で戻す。関連: [[project-codex-do-fallback-unrelated-output-and-pr-merge-worktree-error]]

## 索引の要約
- #1797 は別席の #1792 と同じ修正で DIRTY 化（2026-11-10）
