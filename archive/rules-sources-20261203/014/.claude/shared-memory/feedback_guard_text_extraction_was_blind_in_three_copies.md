---
name: feedback_guard_text_extraction_was_blind_in_three_copies
description: Stop hook 群の assistant 本文抽出が3重複していて全部バグっていた。末尾が tool_use だけだと空文字を返し、実Stop地点の8.3%で番人が盲目化。lib/assistant-text.mjs に集約して解消
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6e2827f5-70df-479b-af47-1864a4ce1f84
  modified: 2026-09-03T12:36:11.257Z
---

**Stop hook の番人が「本文を取れず無言でスキップ」していた。原因は抽出ロジックの3重複。**

2026-09-03 実測。`~/.claude/handoff-gate-skips.jsonl` に
「判定対象の本文が取得できませんでした」が131件（判定機会403回の32.5%）記録されていた。
スキップ記録の `reason` は「transcript_path なし」と書いていたが、
**記録された生入力には transcript_path が入っていた**。理由表示が嘘で、実体は抽出の失敗。

## バグの型（3つの独立実装が全部壊れていた）

1. `tools/stop-gate.mjs` の `latestAssistantText`
   — 末尾から遡り**最初の assistant エントリで無条件 return**。
   そのエントリが `tool_use` だけだと text の抽出結果が空文字になり、そのまま '' を返す。
   さらに `.slice(-60)` で窓が狭く、ツール呼び出しが続くと本文が窓の外に出る
2. `tools/transcript-tail.mjs` の `lastAssistantText`
   — **前方向にループして assistant エントリごとに上書き**。末尾に `tool_use` だけの
   エントリが1つあると、拾った本文が空文字で**塗り潰される**（より悪い）
3. `tools/negative-claim-gate.mjs` — 1 と同型
4. `tools/handoff-quality-gate.mjs` にも4つ目の複製があった（Codex が発見）

影響していた番人: stop-gate / handoff-quality-gate / handoff-info-guard /
doc-link-drive-guard / negative-claim-gate / manual-request-*-gate / verify-before-done-detector。

## 実害の正しい大きさ（過大評価しないこと）

台帳の32.5%を「実害」と読むのは誤り。**使い捨てセッション**（trust-probe / headless /
auto-session の子）が大半で、130スキップのうち transcript が現存するのは2件だけだった。

正しい測り方は**実際の Stop 地点を復元**すること（= 機械生成でない人間の user 発言の
直前にある、text を持つ最後の非 sidechain assistant 本文）。それで測ると:

| 対象 | 旧実装が盲目だった率 |
|---|---|
| 復元した実 Stop 地点 169箇所 | **14回 = 8.3%** |

つまり**実害は 8.3%**。32.5% ではない。

**Why:** 「番人が盲目だから違反率75%なのだ」と最初に結論づけたが、実測したら
8.3% で、真犯人は別（疑問文の無条件免除 = [[feedback_never_stop_on_a_question_that_needs_no_authority]]、
18.3%）だった。**推測で原因の大きさを決めると、小さい方を本命と誤認する。**

**How to apply:**
- 抽出器は `tools/lib/assistant-text.mjs` の `readAssistantText` / `latestAssistantText` /
  `readLastHumanText` に集約済み。**自前で書き直すな**（それが3重複を生んだ）
- 仕様: 末尾から遡り「`type==='assistant'` かつ `isSidechain!==true` かつ
  **text が空白のみでない**」最初のエントリを返す。空なら return せず**遡り続ける**
- スキップは必ず可視化する（`reason` コードを台帳に残す）。
  **見えないスキップは盲目化の温床**で、今回もそれで数ヶ月気付けなかった
- 調査のコツ: skip 記録の `rawHead` は120字で切られ**パスが不完全**。
  ここからファイル存在を判定すると全件「不在」になり誤診する。**`sessionId` で探せ**

関連: [[feedback_stop_hook_active_makes_the_gate_a_one_shot]]
/ [[feedback_never_stop_on_a_question_that_needs_no_authority]]

## 索引の要約
- 番人の本文抽出が3重複で全部バグ（末尾tool_useで空を返す）。実害は実Stop地点の8.3%で32.5%ではない。lib/assistant-text.mjs に集約。
