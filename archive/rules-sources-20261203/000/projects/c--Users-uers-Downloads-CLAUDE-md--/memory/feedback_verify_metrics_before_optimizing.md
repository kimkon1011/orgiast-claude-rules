---
name: feedback_verify_metrics_before_optimizing
description: コスト改善は「指標が正しい」前提を疑い、生ログを直接集計してから着手する(2026-09-20 実測で fail% の2/3が計上バグだった)
metadata:
  type: feedback
---

コスト・性能の改善に着手する前に、**根拠にしている指標そのものを生ログで検算する**。
集計スクリプトが壊れていて、存在しない問題を追いかけることがある。

2026-09-20 実測（`~/.claude/executor-usage.jsonl` 直近7日 3,615行を直接集計）:

- `cost-directive.md` が報告していた失敗率は **3つのうち2つが計上バグ**だった
  - codex「fail 56%」→ status に exit code が生で入っていただけ（124=timeout / 1=error / **欠損=正常**）。真の失敗は 25%
  - skipped「fail 100%」→ 全件 `no-cheap-executor`＝「安い実行者が見つからなかった」件数。プロバイダの失敗ではない
  - groq「fail 53%」→ **これだけ本物**（550件中 http_429 が290件）
- `delegation-health.json` が codexUsedPercent 1% でも「正常」と報告していたのは、
  閾値判定ではなく**既知の異常パターンに当たらなかっただけ**（監視が機能していない型）
- 「安いレーンの失敗が Opus に戻ってコストを押し上げている」という自分の仮説は、
  `claude-fallback` の実ログが **0件**で否定された。Opus 消費の主因は監督自身の thinking（出力の72%）

**Why:** 壊れた指標を根拠に改善策を立てると、効かない所を直して「改善した」と報告してしまう。
仮説が実測で否定されたら、提案をそのまま押し通さず訂正する。

**How to apply:** 「○○の失敗率が高い」「○○が効いていない」と言う前に、集計の**元になっている
生ログ(jsonl)を自分で1回集計する**。ok 判定の条件（`status === 'ok'` だけか、欠損をどう扱うか）を
必ず読む。監視が「正常」と言っている時は、閾値が存在するかを確かめる。
関連: [[feedback_executor_freetier_failover]] [[feedback_concurrent_sessions_share_worktree]]
