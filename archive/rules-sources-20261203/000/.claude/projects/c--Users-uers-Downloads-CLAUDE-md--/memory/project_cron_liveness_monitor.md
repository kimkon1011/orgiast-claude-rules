---
name: project-cron-liveness-monitor
description: GitHub Actions の cron 生存を日次点検する仕組み（cron-liveness-check.mjs）。監視対象と、同じ403で死んでいた2本の記録
metadata:
  type: project
---

`orgiast-claude-rules/tools/cron-liveness-check.mjs` + `tools/cron-watch.json`（2026-08-21 導入、PR #39）。日次の `cost-work-loop.mjs` が best-effort で実行し、結果を `~/.claude/cron-liveness.json` に保存、stale/never を SessionStart の「### 指示」に 🚨 で出す。

- 判定: `gh run list --repo R --workflow W --event=schedule --status success --limit 1` の最終成功。`never`(成功履歴なし) / `stale`(everyDays×1.5 超) / `unknown`(gh 失敗) / `ok`。stale か never があれば exit 1。
- 純関数 `evaluate(entries, lastSuccessByKey, nowMs)` を export しており、テストは `tools/cron-liveness-check.test.mjs`（5ケース）。
- 監視対象を増やすときは `tools/cron-watch.json` に `{label, repo, workflow, everyDays}` を足すだけ。

**同じ真因(actions:read 不足の403)で死んでいた2本**（どちらも `workflow_dispatch` だけは preflight を素通りして成功するので気付けなかった）:
- `orgiast-weekly-bot/weekly.yml` 週次経営指示 — 3週間停止（PR #3 で修正、2026-08-17 の schedule で自動配信復活を確認）
- `orgiast-weekly-bot/daily-top3.yml` 日次TOP3 — **schedule の成功履歴が一度もなかった**（PR #7 で 403、PR #8 で `ADVISOR_NOTES_FOLDER_ID` の渡し漏れを修正。dry-run で完走確認）

**Why:** 「手で叩けば動く」ので壊れて見えない cron を、人の記憶ではなく機械で見張るため。[[feedback-gha-token-missing-actions-read]] [[feedback-delivery-verify-real-render]]

**How to apply:** cron を持つリポを新設したら `cron-watch.json` に登録する。403 を直したら次の層（必須 env の渡し漏れ等）が露出しがちなので、**dry-run で最後まで完走させてから直ったと言う**。

## 索引の要約
- cron‑liveness‑check.mjs。weekly/daily‑top3.ymlが403
