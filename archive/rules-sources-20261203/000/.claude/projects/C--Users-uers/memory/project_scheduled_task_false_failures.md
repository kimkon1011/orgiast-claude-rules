---
name: project-scheduled-task-false-failures
description: 11/22「未修復」4タスクの原因確定。MailStaleDraft は再登録で解決済み、残り3件は指示書あり・11/24 0:00 以降に Codex
metadata:
  node_type: memory
  type: project
  originSessionId: f03d83d5-3e0f-47f1-931f-1fe405d08b72
  modified: 2026-11-23T10:53:19.507Z
---

2026-11-23 19:50 無人セッションで確定（ログ C:\Users\uers\.claude\logs\*.log）。
- MailStaleDraft: 登録引数に `--scheduled` が欠落し、古い下書き残存で exit 2。register-mail-stale-draft-task.mjs を再実行→19:48 実行で結果0・引数に --scheduled を読み戻し済み。**解決**。
- CostImproveLoop: cost-work-loop.mjs の spawnSync 300秒 ETIMEDOUT を「本体は続行」警告なのに exitCode=1（cost-improve-loop.mjs 1795行付近）。ログ EBUSY も多数。
- FunnelProbe(secretary-uptime.mjs): Tailscale 一時 Logged out＋修復コマンド `tailscale up` がフラグ不足で失敗。直近は ok:true 連続。
- KimEditorSweep: 11/23 05:50 に MODULE_NOT_FOUND（nightly-repo 更新中の一時不在と推測）。次回 11/24 05:50 で成否確認。

**Why:** 監査（unattended-job-audit）は終了コードだけで failed を出すため、警告・一時状態を非0にすると毎日通知が積まれる。
**How to apply:** 11/24 0:00 JST 以降に `CODEX_DO_SKIP_CURSOR_AGENT=1 node C:/Users/uers/orgiast-claude-rules/tools/codex-do.mjs --prompt-file C:/Users/uers/Downloads/codex-briefs/scheduled-task-false-failures.md --cwd <rules の作業ツリー> --origin unattended --kind implement --timeout 1800`。終了後 git diff 読み戻し→Windows で node --test→PR→着地。[[project_kim_delivered_spooled]] と同じ夜に回す。
