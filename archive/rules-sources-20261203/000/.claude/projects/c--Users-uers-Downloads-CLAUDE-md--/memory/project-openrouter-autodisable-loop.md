---
name: project-openrouter-autodisable-loop
description: OpenRouter は stalled-session-hourly のタイムアウトと executor-usage の二重記録で failure_rate 自動停止を繰り返し、DeepSeek/Mistral が巻き添え。Codex は修正依頼を辞退した（2026-11-27）
metadata:
  node_type: memory
  type: project
  originSessionId: 3ce0a766-4b47-4bbf-878f-411fc4d68167
  modified: 2026-11-27T13:05:04.855Z
---

2026-11-27 21:50 JST に実測。
- `stalled-session-hourly` が OpenRouter を呼ぶと毎回タイムアウトする（1回160〜240秒）。
- `executor-usage.jsonl` は1回の呼び出しを2行記録する（job 行と tool 行）。そのため `llm-fallback.mjs` の noteCandidateHealth → `fallback-backend-health.mjs` の unhealthyCandidates が失敗を倍に数え、OpenRouter 全体を6時間止める。lane-doctor で戻しても数分で止まり直す。
- DeepSeek と Mistral は gatewayConfig で OpenRouter 経由なので、OpenRouter が止まると「利用可能なキーを持つ候補がありません」で全滅する。
- `lane-repair-log --result unfixable` は reason が billing / quota_wait 等のときしか通らない。

**Why:** codex-do に修正（二重記録をやめる、入力とタイムアウトに上限を付ける、1つの caller に偏った失敗では provider を止めない）を依頼したが、Codex は「自律型LLM実行基盤の稼働率向上」を理由に辞退した（変更0件）。

**How to apply:** 同じ修正を Codex に言い換えて頼み直さない。別のAIに回して迂回もしない。kim の [CLAUDE-IMPL-OK] があれば Claude が直す。無ければ kim の判断を待つ。指示書の中身は上の3点。
