---
name: project-delegation-health-self-heal-loop
description: "委譲の異常(Codex偽上限・cooldown暴走・無人ジョブのClaude落ち)を人が指摘する前に夜間スクリプトが検出→自動修復→根本原因を auto-session に起票するループ(2026-09-09 PR #319)"
metadata: 
  node_type: memory
  type: project
  originSessionId: d3eaac17-92a9-4945-99ff-2d5fe4ead884
  modified: 2026-09-08T16:27:10.706Z
---

kim 2026-09-09:「Codex の偽陽性とかも、こちらから指摘して初めて発覚するのではなく、Claude Code 側で結果を見て原因解決をループで行えないか」。

**仕組み** (`tools/delegation-health-check.mjs`、nightly-batch.ps1 から毎晩・LLM 不使用):
- 入力: codex-limit-history.jsonl / provider-cooldown.json / executor-usage.jsonl / WSL `~/.codex/sessions` の rate_limits.primary.used_percent（grep で primary ブロックだけ抜く。cat すると 16MB 超で ENOBUFS）
- 検出: codex_false_usage_limit（上限記録あり × 実測<90%）/ cooldown_too_far（+7日超）/ unattended_claude_fallback / fallback_low_yield / codex_empty_output / provider_balance_exhausted
- 自動修復: 偽 cooldown・7日超 cooldown はエントリ削除
- 起票: `~/.claude/next-session.md` 現在ブロックの残TODO先頭に `[delegation-health:<id>] ...` 行（3日デデュープ）。翌夜の auto-session が Codex で修正
- 可視化: `~/.claude/delegation-health.md` を COST-DIRECTIVE の「プロバイダ健全性」直前に挿入

**Why:** 症状（codex 24h usage-limit 9回）は毎朝 COST-DIRECTIVE に出ていたのに「異常→修正タスク」の経路が無く 3 日放置された。memory に書くだけでは直らない。機械が起票して機械が直す経路にする。

**How to apply:** 新しい委譲の失敗型を見つけたら、memory に書くだけでなく delegation-health-check.mjs にチェックを1つ足す（テスト付き）。
関連 [[verify-codex-do-quota-detection-false-positive]] [[feedback-never-trade-dev-quality-for-cost]] [[project-cost-work-loop]]
