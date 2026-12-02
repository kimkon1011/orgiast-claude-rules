---
name: feedback-fable-consult-lanes
description: kim 承認(2026-09-10)の実行レーン制。Fable は相談と判定だけ、実行は 非Claude(Codex/Gemini/Groq…) → 失敗時のみ Sonnet サブエージェント → Opus は設計判断のみ。Fable 本体の直接ツール操作は 4回警告/8回停止
metadata:
  type: feedback
---

**Fable 5.1 は kim の相談相手(メインループ)として使う。ただし作業は Fable 本体がやらない。**
依頼の内容で実行先を決め、Fable は「判定・委譲・結果確認」の 3 ターン以内に収める。

| レーン | 主経路 | 失敗時 |
|---|---|---|
| consult(質問・相談・判断) | Fable が自分で答える(Read/Grep 数回まで) | — |
| implement / edit-small | Codex(`tools/codex-do.mjs`、内蔵で Gemini/DeepSeek へ FB) | Sonnet サブエージェント |
| verify(テスト・確認・レビュー) | `codex-do --review` / `gemini -p` | Sonnet サブエージェント |
| bulk(分類・抽出・要約・返信・N件) | `llm-ask --category`(Groq/Gemini/OpenRouter 実測最安)、20件超は夜間 batch-enqueue | Sonnet サブエージェント |
| mcp(Drive/Gmail/Discord/Calendar) | Sonnet サブエージェント(非Claude は届かない) | — |
| design(複数仮説・アーキテクチャ) | Fable 本体、または Agent model:"opus" | — |

**Why:** 2026-09-10 の実測で、上限消費の 72% は「Fable 本体が 15〜18 万 tok の文脈を抱えたまま 1 メッセージあたり 47 回ツールを叩く」分だった([[feedback-fable-limit-drain-2026-09-10]])。kim は「単純編集・確認・量産 → Sonnet」に対し「他の AI は使えないのか」と問い、**Sonnet は非Claude が全部落ちた時の最後の手**に格下げした。

**How to apply:**
- UserPromptSubmit hook `cost-routing-gate.mjs` が先頭に `[実行レーン] <lane> → 主/失敗時` を注入する。それに従う。
- PreToolUse hook `pretooluse-lane-guard.mjs` が Fable/Opus 本体の直接 Bash/PowerShell/Edit/Write を数え、implement/edit-small/verify/bulk レーンで 8 回目を deny する。例外は user 指示に `[LANE-OK]`、または `~/.claude/cost-enforce-override`。
- `Agent` はメインが Fable のとき `model` 省略を deny(Fable 継承=単価2倍)。sonnet/haiku/opus を明示。
- 状態: `~/.claude/session-lane/<session_id>.json`、しきい値: `~/.claude/lane-guard.json`。
- ルール本文: ONBOARDING.md §1.18.1(2026-09-10 追加)。

関連: [[feedback-no-fable5-subagent]] / [[feedback-codex-for-coding]] / [[feedback-cost-effectiveness-first]]
