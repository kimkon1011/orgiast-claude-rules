---
name: project_codex_usage_limit_as_failure_rate
description: 「kim-PC の codex が停止（disabled・原因未分類）」通知の正体＝ChatGPT利用上限が failure_rate に数えられた分類漏れ（11/30 確定）
metadata:
  node_type: memory
  type: project
  originSessionId: a7a9239b-daca-493a-9b04-45649e93a602
  modified: 2026-11-30T14:18:44.478Z
---

2026-11-30 確定: codex の disabled は故障ではなく ChatGPT 利用上限（12/2 05:27 JST 解除）。executor-usage.jsonl の行が status=error（stderrTail に usage limit）のため fallback-backend-health.mjs の isQuotaOutcome をすり抜け、failure_rate 6/6 → lanes-disabled → lane-health reason=disabled。lane-repair-log は disabled を「未分類」として unfixable 記録を拒否する。

**Why:** 同じ通知が出るたびに無人セッションが再調査して Claude 枠（7日92%）を消費する。
**How to apply:** 再調査しない。修正指示書 Downloads/codex-briefs/codex-usage-limit-counted-as-failure-rate.md を 12/2 05:27 以降に codex-do で実行→監督がテスト・PR。kim-inbox info ki-20261130141837-b84f。next-session.md の notify-kim:64f655313a33f96b5063 行は無人で編集不可、対話で差し替え。関連 [[project_lane_disabled_expired_relapse]] [[feedback_unattended_next_session_edit_denied]]
