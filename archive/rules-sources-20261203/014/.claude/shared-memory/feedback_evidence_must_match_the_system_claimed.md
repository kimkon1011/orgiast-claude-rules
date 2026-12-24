---
name: feedback-evidence-must-match-the-system-claimed
description: システムAを照会した証拠で、システムBの状態を断定してはならない。断定の対象と照会先の vendor は一致させる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9e045c82-80bd-4dc6-b716-1f85a11db3b2
  modified: 2026-09-24T11:29:56.562Z
---

外部状態を断定するときは、**断定の対象システムそのもの**を照会した証拠が要る。別システムを調べた事実は免除にならない。GitHub Actions のログを見て Anthropic の課金状態を語る、Vercel のログを見て Google の権限を語る、といった「隣のシステムの証拠」での断定は禁止。

**Why:** 2026-09-22〜24 の Anthropic クレジット残高事故。`tools/external-state-claim-gate.mjs` の `hasDirectQueryEvidenceFromRaw()` は vendor CLI を1つでも叩いていれば `direct = true` を返す実装だったため、**`gh` で GitHub を叩いた証拠が、Anthropic の課金状態に関する断定の免除に使われた**。gate は存在していたのに構造的に素通りした。ルールの文章を増やしても防げなかった、という点が重要（CLAUDE.md には既に「Claude 側ログの不在は外部システムの不在の証拠ではない」という条文があり、それも破られた）。

**How to apply:** 断定文を書く前に「この文が述べているのはどの vendor の状態か」「自分はその vendor を今ターンで直接照会したか」を照合する。一致しないなら「未確認」と書く。照会済みなら本文に `[直接照会: <システム名>]` を残す。機械的な歯止めは `external-state-claim-gate.mjs` の vendor 一致判定（`queriedVendorsFromRaw` / `claimVendor`）。関連: [[feedback-reported-symptom-is-fact-not-hypothesis]]、[[feedback-external-state-only-by-direct-query]]
