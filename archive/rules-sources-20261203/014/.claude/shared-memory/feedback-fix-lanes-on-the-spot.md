---
status: PROMOTE
count: 8
name: feedback-fix-lanes-on-the-spot
description: 安いAIレーンの不調は依頼して放置せずその場で直す。このPCを触っているのは管理者本人なので直接頼む。「生存✅」を信用せず全レーン実呼び出し
metadata:
  node_type: memory
  type: feedback
  originSessionId: c70da63f-3400-4cd4-81f1-179604131b9f
  modified: 2026-10-29T13:45:18.668Z
---

安いAI（Codex・Gemini・DeepSeek・GLM・Groq・OpenRouter・Mistral・Grok 等）が動いていなければ、その場で直して復旧を実測するまで同じセッションで完結させる。別PC・fleet-mail・次セッションへ依頼して放置は禁止。人にしかできない操作が要るなら、このPCを操作している 管理者 本人にその場で直接頼む。

**Why:** 2026-10-29 管理者「誰かに依頼して放置ではなく即座に解決っていったやん。これを触っているのは管理者。絶対ルールに」。同日、mistral の既定モデル mistral-large-latest が tier_not_allowed 403 なのに lane-doctor の監視対象外で「生存 ✅」表示のまま放置されていた（PR #1298 で既定を open-mistral-nemo へ・mistral/grok を監視追加）。

**How to apply:** 「動いてる？」と聞かれたら SessionStart の生存行を根拠にせず `llm-ask --provider <各社> --no-fallback --prefer-provider --max 400` を全社分＋codex-do の小タスクで実測。--max 20 だと推論モデル(gpt-oss/glm)は出力空になるが故障ではない。lane-repair-first-gate は nightly-repo の絶対パス（`node C:[path] ...`）でしか通らない。cerebras/genspark は keyserve 配布対象外＝未契約で故障ではない。関連: [[codex-lane-native-windows]]
