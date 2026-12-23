---
name: project-nightly-health-remediate-loop
description: 夜間ジョブ異常の Discord 通知は 2026-09-10 から「自動修復→PR→人へ」の閉ループ(nightly-health-remediate.mjs)が後段に付いた。異常報告を見たら remediate の台帳を先に見る
metadata: 
  node_type: memory
  type: project
  originSessionId: ddec86d8-eb45-4de4-ae05-3b8a4ea319bf
  modified: 2026-09-10T07:45:16.512Z
---

2026-09-10 kim「Discord で報告してくれている問題やエラーは解決を自動で進めてほしい」を受け、
tools/nightly-health.mjs（検知・DM 通知のみ）の直後に tools/nightly-health-remediate.mjs を
OrgiastMorningBatch チェーン（open-work → next-actions → nightly-health → remediate）に追加。

流れ: Playbook 6種（初回未実行・自然回復・failover成功・hung停止・stale再実行・EBUSY）→
Codex 修理レーン（codex-do --prompt-file、隔離 worktree、PR に automerge ラベル、1回3件・45分）→
上限/PR待ちは deferred（次回持ち越し、人に回さない）→ 本当に無理なものだけ pending-decisions + DM。
台帳: ~/.claude/nightly-health-remediate-ledger.jsonl / logs/nightly-health-remediate.log。

同日に根治した実測の真因（再発したら疑う順）:
- 夜間バッチ 28時間走行 = groq 日次上限 429 を 87秒×3 リトライ×保留134件。batch-run に 06:30 デッドライン。
- OrgiastDiscordTaskDigest に Discord パスのアクションが欠けていた（1アクション登録）→ register-discord-task-digest.ps1 再実行で復旧。
- fleet-poller.log は失敗時しか書かれていなかった（常に「滞留」誤検知）。
- cost-weekly-improve.log 不在 = タスク初回未実行の誤検知。

**Why:** 通知だけの監視は「読む」手作業を kim に積む。修復まで自動化し、人へは3要素（何が起きた/何を試した/判断1点）でのみ渡す。
**How to apply:** Discord の「夜間ジョブ異常」を見たら、まず remediate の台帳と PR 一覧を確認し、未対応のものだけ扱う。関連: [[feedback-minimize-user-work-absolute]] [[feedback-gates-themselves-create-user-effort]]
