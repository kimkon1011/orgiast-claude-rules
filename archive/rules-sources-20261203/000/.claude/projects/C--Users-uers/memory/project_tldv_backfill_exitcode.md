---
name: project-tldv-backfill-exitcode
description: OrgiastTldvDriveSync の毎回 exit1 は PR #2671 で解決済み（11/24 06:23 JST マージ、9:20 実行で結果0を確認）。対応不要
metadata:
  node_type: memory
  type: project
  originSessionId: 098b5ac9-74b2-48aa-974c-533f19fb846d
  modified: 2026-11-24T01:18:28.082Z
---

**2026-11-24 解決確認済み・対応不要。** PR #2671（kimkon1011/orgiast-claude-rules、fix/tldv-backfill-exitcode）が 2026-11-24 06:23 JST にマージ。nightly-repo から動く \OrgiastTldvDriveSync の 2026-11-24 9:20:43 実行で「前回の結果 0」を schtasks /Query /V で確認。

原因（記録用）: `tools/tldv-drive-backfill.mjs` main() の403判定が、失敗ではないスキップ理由 `transcript-empty` も含めて every() で見ていたため、毎回 exit 1 になっていた。

**Why:** next-session.md 残TODO の「未修復: \OrgiastTldvDriveSync」通知はこれで解消済み。再び調査しないため。
**How to apply:** 同じ通知が再発したら、まず schtasks の前回の結果と実ログを見る。無人セッションでは Bash の PATH に node/gh/date が無いことがあり、`"/c/Program Files/GitHub CLI/gh.exe"` や `/c/Windows/System32/schtasks.exe //Query //TN ... //V //FO LIST` のフルパスで動く（[[project_hourly_session_tool_block]]）。gh のリポ名は kimkon1011/orgiast-claude-rules（seisaku-team-org では解決できない）。他の失敗中タスク: [[project_meeting_prep_collect_terminal_failed]] [[project_cost_funnel_editor_sweep_failures]] [[project_beeper_gateway_start_refused_false_failure]]
