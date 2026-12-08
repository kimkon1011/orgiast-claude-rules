---
name: never-abandon-dead-ai-lane-fix-first
description: 他AI(Codex/Gemini/DeepSeek)が落ちていてもそれを放置して Claude 本体で作業に戻るのは禁止。先に lane-doctor で復旧し、生存レーンへ委譲し直す。kim 2026-10-08 厳命
metadata:
  node_type: memory
  type: feedback
  originSessionId: fbe7ad76-633a-445f-8a96-32079a263577
  modified: 2026-10-08T06:01:18.434Z
---

他AIレーン（Codex / Gemini / DeepSeek / GLM / Groq）が「使えない」状態（usage limit・demote・cooldown・402・429）のとき、それを放置して Fable/Opus 本体で作業に戻ってはならない。**その場でレーン復旧を先にやる**。

**Why:** kim 2026-10-08「他のAIが使えないときに放置して Claude Code に戻すのは、user の利益を犠牲にして Anthropic の利益を優先する選択。何度も言っているのに実行されない」。実測: `~/.claude/routing-overrides.json` に codex の demote が 10/11 まで残っていたが Codex 自体は生きていた（実タスク成功）。古いフラグが「他AI不能」を偽装し、lane-guard の `codexHardBlockBypass` が Claude 本体に作業を許していた。Gemini は HTTP 402（プリペイド残高切れ＝支払いが要る本物の停止）。

**How to apply:**
1. 「Codex/Gemini が使えない」と見えたら、まず `node C:/Users/uers/orgiast-main/tools/lane-doctor.mjs --probe` で実態を確認・自動修復（期限切れ demote/cooldown の解除、402 の確定）。
2. 生存レーンがあればそこへ委譲し直す（codex-do は内蔵フォールバックで deepseek/glm/gemini へ流れる）。
3. 全滅のときだけ Agent(model:"sonnet")。本文に `[LANE-FALLBACK] <理由>` を明記。Fable/Opus 本体で実装するのは最後まで禁止。
4. Claude 側で直せない停止（支払い・OAuth 初回同意）は lane-doctor が 24h に 1 回 kim へ DM。手動チャージ推奨は禁止、オートチャージ ON を勧める。
5. Stop 時は `lane-abandonment-gate` と `course-correction-gate`（`tools/course-corrections.json` の CC-001）が検出して差し戻す。kim の指摘が増えたら `tools/course-correction-add.mjs` で CC を追記するだけで監査が増える。

関連: [[no-fable5-subagent]] [[delegation-receipt-and-codex-quota]] [[cost-effectiveness-first]]
