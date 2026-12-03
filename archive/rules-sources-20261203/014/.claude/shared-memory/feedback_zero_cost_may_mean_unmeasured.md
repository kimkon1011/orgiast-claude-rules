---
name: feedback-zero-cost-may-mean-unmeasured
description: コスト台帳の「0円/低額」は支出ゼロではなく未計測のことがある。計測経路を確認せずコスト判断を出さない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: bce3f078-d514-4cc3-95b9-c575b5975325
  modified: 2026-09-17T12:24:39.379Z
---

コスト台帳（`~/.claude/executor-usage.jsonl`、cost-directive の各プロバイダ金額）が示す「0円」「ごく少額」は、**支出が無いことの証拠にならない**。その経路が計測対象に入っているかを先に確認する。入っていなければ金額ではなく「未計測」と書く。

**Why**: 2026-09-14 実害。Gemini の cost-directive が「直近7日 $0.46（¥69）/ 無料枠5,000中71回 / 月上限¥20,000 に対し 0.3%」と出していたので、「費用対効果は良い、むしろ使い足りていないので Gemini へもっと流すべき」と kim に提案した。実際は **9/1〜9/8 の8日間で ¥20,000 を使い切ってオートチャージが月上限で停止し、残高 -¥242 で6日間 Gemini が完全に止まっていた**。台帳に載っていた9月実績は ≒$1.4 で、**請求の約99%が台帳外**だった。原因は `gemini-cli` MCP（`ask-gemini`）経由の呼び出しが llm-ask/cheap-code を通らず台帳に1行も書かれないこと。「呼び出し回数が少ない＝使っていない」と読んだが、真相は**使えなかった**（枠切れで死んでいた）。結論が実態と正反対になった。

**How to apply**:
- コスト判断を出す前に「この数字はどの経路を数えているか」を1回確認する。MCP 経由・Web UI 経由・他サービス相乗りの課金は台帳に載らないのが既定と思え。
- 未計測が混ざるなら金額を断定せず、**未計測件数を必ず併記**する（`うち未計測 N 件（実費はこれより大きい）`）。`tools/gemini-budget-guard.mjs` は未計測が2割超で `level=unknown` を返す。この `unknown` を `ok` と読み替えない。
- 「呼び出しが少ない」を「余裕がある」の根拠にしない。枠切れ・cooldown・429 で**死んでいて呼べなかった**可能性を先に潰す（プロバイダ健全性の fail 率と cooldown を見る）。
- 外部の課金状態そのもの（残高・上限・停止有無）は台帳ではなく**そのシステムを直接照会**して確かめる → [[feedback_external_state_requires_direct_query]]
- 関連: [[feedback_cost_effectiveness_first]] / [[project_cost_monitoring]] / [[feedback_hook_budget_from_transcript_measurements]]
