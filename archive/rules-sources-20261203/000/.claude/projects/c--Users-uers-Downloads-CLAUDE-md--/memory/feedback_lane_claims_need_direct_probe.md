---
name: lane-claims-need-direct-probe
description: AIレーンの停止・残高切れ・入金必要・全滅を kim に断定する前に、lane-doctor --probe 等で直接呼び出して実測する。lane-watch の表示や連鎖出力の文言をそのまま信じない
metadata:
  node_type: memory
  type: feedback
  originSessionId: fe31e35e-42bb-4c6a-b078-9b75b7283603
  modified: 2026-11-17T07:40:11.562Z
---

AI レーン（Codex／Gemini／DeepSeek など）について「停止」「残高切れ」「入金が必要」「全滅」と kim に断定する前に、**そのレーンを直接呼び出して実測する**（`node tools/lane-doctor.mjs --probe`、または `CODEX_DO_CHEAP_FIRST=0` で codex-do を単体実行）。`lane-watch/status.md` の表示と、codex-do の連鎖出力に混ざる他レーンの文言（例: Gemini の 402）は、自レーンの原因として扱わない。稼働中のレーンが1つでもあれば「全滅」とは言わず、そのレーンへ渡し直して作業を続ける。

**Why:** 2026-11-16〜17、レーン監視が Codex を「billing」と誤表示した（Gemini の 402 文言が連鎖出力に混ざった）。私がそれを信じて kim に「Codex と Gemini の入金が必要」と報告し、稼働中の DeepSeek・OpenRouter・Grok があるのに「全滅」と断定して待った。kim が「Codex は使えるはず」と指摘して発覚した。実測は 24h で 33 回呼び出し・失敗 4・billing 0 だった。

**How to apply:** 停止や入金を kim に伝える前に実測し、応答に `[LANE-PROBE: lane=… at=… direct=yes result=… evidence=…]` を書く（lane-claim-evidence-gate が検査する予定。PR 着地後に有効）。実測できなかったときは「未確認」と書く。codex-do は既定で安いAI先なので、Codex を使いたいときは `CODEX_DO_CHEAP_FIRST=0`。無人枠（--origin unattended）は対話席で使わない。関連: [[feedback-prove-necessity-before-asking-user]]
