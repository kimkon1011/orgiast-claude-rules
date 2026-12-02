---
name: feedback-executor-freetier-failover
description: 安いAI実行者は無料枠切れで黙って死ぬ。402/401/403は即次候補＋クールダウンで恒久スキップ、日次上限で暴走を止め、受け皿の課金を惜しまない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 257a128e-8d96-4d00-966d-03f2ea017140
  modified: 2026-08-20T05:40:28.520Z
---

**安いAI実行者は「導入済み」でも無料枠が切れると黙って死ぬ。しかも死んだことが記録されない**（2026-08-19 発覚 / 2026-08-20 恒久対策 PR #30）。

## 2026-08-20 実測（直近7日 `~/.claude/executor-usage.jsonl`）

| provider | ok | fail | 状態 |
|---|---|---|---|
| groq | 120 | 34 | 429×31 = **1番手が22%落ちる** |
| openrouter | 125 | 9 | 402×8 `This account never purchased credits` |
| gemini | 2 | 30 | 429×29 = **94%死亡**。ただの遅延要因 |
| deepseek / grok / kimi | 13 | 1 | 前払いで無傷＝**本来の受け皿** |

**無料枠は「安い」が「当てにならない」。前払い別勘定だけが受け皿になる。**

## 見落としやすい2つの真因

1. **共有フォールバックを使っていない呼び出し側が壊れる。** `llm-ask.mjs`/`batch-run.mjs` は
   `callWithFallback` で正常でも、`session-triage.mjs`（自前ループ `groq,openrouter,gemini`＝3つ中2つ死亡・
   さらに **15秒 exec timeout が内側のフォールバック連鎖を殺す**）と `line-digest.mjs`（2択ベタ書き）は別物だった。
   **「フォールバックは実装済み」ではなく「この呼び出し経路で実際に着地するか」で判定する。**
2. **OpenRouter の Auto Top-Up は初回の手動購入まで一度も発動しない。** 有効化しただけでは永久に $0 で、
   402 の本文が `This account never purchased credits` になる。残高画面の
   **Recent Transactions が 0件なら「課金設定済み」ではない**。$10 購入で解消（実測 402 → 正常応答）。

## How to apply

- **`401`/`402`/`403` はリトライせず即次候補**。`429`/`5xx`/ネットワーク例外だけリトライ（指数バックオフ・`Retry-After` 尊重・60秒超は待たず次へ）。
- **クールダウンで恒久スキップ**（`~/.claude/provider-cooldown.json`）: 401/402/403 は6時間、429 は `Retry-After`（既定30分）。成功で解除。
  **全候補がクールダウン中なら無視して全部試す** — 候補ゼロで受け皿を消すのが最悪の失敗。
- **候補列は課金プールを跨がせ、実測で生きている最安の前払いを死んだ無料枠より前に置く**。
  現行: `groq → cerebras(定額) → deepseek → openrouter → gemini → grok → kimi`。
- **日次スペンド上限**（`ORGIAST_LLM_DAILY_WARN_USD` 既定$1 / `ORGIAST_LLM_DAILY_HARD_USD` 既定$5）で暴走を止める。
- 失敗も台帳に記録（`status`/`attempt`/`failover`）。記録しないと壁の存在自体を誰も検知できない。本文は記録しない。
- ログは1ホップ1行で、ラベルと理由を必ず一致させる。

## コスト判断（迷ったら受け皿に金を払う）

安いAI実行者の実額は**7日で $0.10＝月 $0.44**。全部いちばん高い受け皿(grok/kimi $3/$15)に落ちても**月 $3.8**、deepseek なら月 $0.33。
同期間の Claude 本体は out 11,401k tok。**受け皿の課金より、フォールバック不全で作業が Claude へ逆流するコストの方が3桁大きい。**
受け皿の残高切れをケチる判断は常に間違い。上限だけ付けて払う。

## 実装・検証

`tools/llm-fallback.mjs`（`llm-ask` / `batch-run` / `line-digest` / `session-triage` が共有）。PR #18 → **#30**。
E2E: groq 強制失敗 → deepseek へ**1ホップ着地**、2回目は `[cooldown] groq はスキップ` で即スキップ、
上限超過で停止、`session-triage --llm` 成功3/失敗0。

[[feedback-test-state-leaks-into-real-environment]] [[project-ai-executor-tools]] [[project-cost-work-loop]] [[feedback-delegation-paths-fail-silently]] [[feedback-qwen-fleet-evaluation]]

## 索引の要約
- 402→次候補6h冷却
