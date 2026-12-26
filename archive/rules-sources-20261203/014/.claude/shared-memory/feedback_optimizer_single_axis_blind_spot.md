---
name: feedback-optimizer-single-axis-blind-spot
description: 自動改善ループが費用だけを見ると、高性能だが高価な新AI（Muse Wonder/Gemini 4 Argon 等）を構造的に見逃す。偵察は品質軸も必須
metadata:
  node_type: memory
  type: feedback
  originSessionId: 63b818c4-2518-4392-a744-9721ff116461
  modified: 2026-10-15T01:06:16.524Z
---

model-scout（新AI偵察）は「現行より安いモデル」しか候補にせず週1回だったため、2026-10-12〜13 の Muse Wonder・Gemini 4 Argon・GPT-6.1 Sol・Sonnet 5.5 を全部取りこぼし、kim の Facebook スクショ指摘で初めて組み込んだ（2026-10-15）。

**Why:** kim「ユーザーが指摘しないと組み込めないのはおかしい。最新AI状況を自動で把握して改善ループで回せ。全アカウント全PCに適用」。単一指標の最適化ループは別軸の改善を原理的に拾えない。

**How to apply:** 改善ループ・偵察を設計／レビューするときは「どの軸の改善を見ていないか」を必ず書き出す（費用・品質・速度・新機能）。新AIは価格不問でフロンティア各社の新モデルを毎日 eval に入れ、品質+5ptなら高価でも格上げ提案。eval の単価はカタログ実単価で計算（他モデル単価で代用しない）。関連: [[feedback-cost-effectiveness-first]] [[feedback-never-trade-dev-quality-for-cost]]
