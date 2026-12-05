---
name: project_zero_sweep_aujust_originals
description: feedback-zero-sweep が毎晩 exit 1 になる最後の原因＝aujust 原票3件の完了未更新（2026-11-27 確定）と承認待ち
metadata:
  node_type: memory
  type: project
  originSessionId: a43696c7-c1be-4a48-a852-4a4c34ff8725
  modified: 2026-11-27T13:59:22.302Z
---

2026-11-27 確定: 夜間 feedback-zero-sweep の exit 1（unknown_rows=aujust／営業自動化:Issue完了・原票の完了更新待ち）は、kimkon1011/aujust-sales-automation の Issue #173/#174/#175（cr568 が 11/07 に COMPLETED で閉じた・修正 commit/PR #182 確認済み）に対応する Supabase 原票3件（source_id 73f35da5-…, b82969df-…, 1d4a5d1f-…）が未完了のままだから。倉庫アプリは repo_unreachable で失敗に数えない（#2619）。

Issue close→原票完了の自動同期はどこにも無い（feedback-done-notify は通知のみ、zero-sweep の 179 行は意図的に原票を正とする）。

**Why:** 原票更新は本番データ変更なので無人では実行せず、kim-inbox ki-20261127135829-ee69（可=3件更新＋自動同期をCodex実装／更新のみ／否）で承認待ち。
**How to apply:** 承認後に3件の status を完了へ更新し読み戻し、翌晩 nightly-batch ログで zero-sweep が ok か確認。調査し直さない。関連: [[project_nightly_fleet_busy_xai403]] [[project_warehouse_repo_unreachable]]
