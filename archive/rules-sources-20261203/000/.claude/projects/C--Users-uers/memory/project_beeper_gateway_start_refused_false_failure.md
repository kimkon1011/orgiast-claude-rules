---
name: project_beeper_gateway_start_refused_false_failure
description: BeeperGateway/Forward の「未修復 failed」は誤検知（Running 中の IgnoreNew 起動拒否 0x800710E0 を unattended-job-audit が失敗扱い）
metadata:
  node_type: memory
  type: project
  originSessionId: 4a19b390-06d4-46fd-be7e-1ca695084c4f
  modified: 2026-11-23T18:34:13.241Z
---

2026-11-23 20:2x 実測: \OrgiastBeeperGateway・\OrgiastBeeperGatewayForward は state=Running、ポート 23381/23380 LISTENING で正常稼働。前回結果 -2147020576(=0x800710E0) は5分繰り返しトリガーが IgnoreNew で弾かれた印。tools/unattended-job-audit.mjs:18/68/87 が Running でもこれを failed にしている（nightly-health.mjs:21 は正しく扱う）。

**Why:** 毎日「🚨 未修復」通知と next-session 修復TODO（31/33）が積まれる誤検知。
**How to apply:** 11/24 03:2x 無人で着手→無人 Codex 枠 8/8 切れで中止（main 未修正を確認）。準備済み: worktree Downloads/wt-task-start-refused（ブランチ fix/task-start-refused-running・差分なし）、実行用指示書 Downloads/codex-briefs/beeper-gateway-start-refused-run.md。11/25 0:00 以降に codex-do --cwd その worktree で実行→Windows で node --test・diff --check→コミット→pr-land。ゲートウェイの再起動・再登録はしない。同型: [[project_scheduled_task_false_failures]] [[project_tldv_backfill_exitcode]]
