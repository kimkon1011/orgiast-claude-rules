---
name: project-meeting-prep-collect-terminal-failed
description: OrgiastMeetingPrepCollect 毎時失敗は PR#2659（11/24 02:57 JST マージ）で解決。11/24 10:40 実行で結果 0 を確認。対応不要
metadata:
  node_type: memory
  type: project
  originSessionId: 9cd87b70-fab5-4ce4-93ac-099179da4525
  modified: 2026-11-24T02:20:13.819Z
---

原因（11/23 確定）: `\OrgiastMeetingPrepCollect`（meeting-prep-dispatch.mjs collect）が、会議日 11/16〜18 の再試行不可な失敗バッチ3件を毎時 errors に積み直し、exitCode 1 になっていた。

解決: PR #2659（fix/meeting-prep-terminal-failed、コミット 5df463bb）が 2026-11-24 02:57 JST にマージ済み。2026-11-24 10:40:01 の実行で schtasks の前回の結果 = 0 を確認（11:08 の無人セッション a7be0c60）。**対応不要。** 指示書 Downloads/codex-briefs/meeting-prep-terminal-pr.md は使用済み。

**Why:** 引き継ぎ（memory）が「push/PR 未実施」のまま残り、別の無人セッションが同じ作業を再度選びかけた。
**How to apply:** 引き継ぎにある PR 作業は、着手前に `gh pr list --head <branch> --state all` で既に着地していないかを確かめる。PowerShell の Get-ScheduledTaskInfo は parse timeout になりやすいので、タスク結果は Bash の `schtasks //Query //TN <名前> //V //FO LIST` で読む。関連: [[feedback_no_cd_into_worktree_unattended]] [[project_lane_guard_budget_misjudge]]
