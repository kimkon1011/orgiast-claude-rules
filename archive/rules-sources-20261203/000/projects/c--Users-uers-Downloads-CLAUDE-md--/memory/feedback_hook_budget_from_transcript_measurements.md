---
name: feedback-hook-budget-from-transcript-measurements
description: SessionStart フックの実行時間は transcript の hook_success attachment に durationMs として既に残っている。再実行せずに合計を監視できる（同一起動は toolUseID を共有）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 99016b43-be2f-4139-be86-e7e4f2a6b2ff
  modified: 2026-09-13T20:53:04.011Z
---

Claude Code の transcript（`<home>/.claude/projects/<slug>/<sessionId>.jsonl`）には、**フック 1 本ごとの実測が既に残っている**。行の入れ子に
`{"type":"hook_success","hookEvent":"SessionStart","toolUseID":"086b67e1-…","command":"node \"…\"","durationMs":2206,"exitCode":0}`
があり、行トップレベルに `timestamp`。**フックを再実行しなくても起動コストを測れる**（`tools/hook-budget-check.mjs` がこの方式。PR #402）。

**Why:** 以前は settings.json の SessionStart を 1 本ずつ手で回して計測していた（副作用のあるフックを起動してしまう・毎回手作業）。実測は既に取れているので読むだけでよい。

**How to apply:**
- **同じ 1 回の起動の SessionStart フックは全て同一の `toolUseID` を共有する**（実測: 1 起動 = 1 toolUseID、8 本）。これでバッチを厳密に区切れる。1 グループは並列なので **critical path = グループ内最大・グループ間合計**で見積もる（単純合計は過大）。
- **`hookEvent:"SessionStart"` でも `durationMs` / `command` を持たない幽霊エントリがある**（`hookSpecificOutput` 由来の入れ子。timestamp が最新のため「最新バッチ」に選ばれ、計測 0 件 → 未計測の timeout 合計で偽警告になる）。**`Number.isFinite(durationMs) && command` が非空のものだけを有効エントリにすること**。
- **未計測フックの timeout 単純合計を判定に混ぜない**。settings.json の SessionStart は 29 本あり timeout 合計は 289 秒。閾値 30 秒に対し毎回鳴って狼少年化し、誰も見なくなる。判定は実測 criticalPath のみにし、未計測は「実測値は下限」と情報表示するだけにする。
- **timeout 超過の実測は「予算超過」ではない**（設定不整合）。`over` に入れず本文に併記 + 台帳に残す。実例: `secretary-pc-ensure-running.ps1` が timeout 5s に対し実測 6.5s・exitCode 未記録（＝切られて出力が失われている疑い）。
- async:true のフックは記録に残らないことがあるので、29 本設定に対し記録 8 本のような**差は異常ではない**。未計測として扱う。
- 関連: [[feedback-sessionstart-hook-budget-breaks-vscode-init]] [[feedback-hooks-no-process-exit-use-stdin-timeout]] [[feedback-subagent-done-report-needs-independent-verify]]
