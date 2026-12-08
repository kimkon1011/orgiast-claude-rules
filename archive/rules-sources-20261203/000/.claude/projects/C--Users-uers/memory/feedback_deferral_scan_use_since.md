---
name: feedback_deferral_scan_use_since
description: permanent-fix-deferral-scan.mjs は --since なしだと15分超で打ち切られる。--since <ISO> で直近だけ回す（約10分）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8f11d88d-8cbf-40a4-a94d-ee63cdddfe77
  modified: 2026-11-29T22:12:45.888Z
---

`tools/permanent-fix-deferral-scan.mjs` を引数なしで実行すると全期間を走査し、15分の背景上限で kill されて出力ゼロになる（2026-11-30 実測）。`--since 2026-11-29T00:00:00Z` のように直近へ絞ると約10分で exit 0。無人で ~/orgiast-claude-rules（Downloads 配布ツリー）の tools を呼ぶと import 不整合で落ちることがあるので `C:/Users/uers/.claude/nightly-repo/tools/` を絶対パスで使う。LANE-REPAIR-FIRST ゲート下でも絶対パスの lane-doctor/lane-repair-log は通る。

**Why:** handoff-audit 再発確認で全期間スキャンが空振りし、15分を失った。同日 05:37 に別セッションが同じ確認を済ませていた（重複着手）。
**How to apply:** 再発確認は前回確認時刻以降を --since で回す。着手前に stop-gate-runner-ledger で同目的の直近実施を確かめる。[[project_stale_dist_tree_000]]
