---
name: feedback-codex-do-cheap-first-unreliable-for-design
description: codex-do の cheap-first（DeepSeek 代替）はデザイン修正・PR 着地で誤報告や劣化成果物を返す。デザイン・外部反映は CODEX_DO_CHEAP_FIRST=0 で Codex 本体を使う
metadata:
  node_type: memory
  type: feedback
  originSessionId: e50bea8a-a15b-4433-97da-17f90a185578
  modified: 2026-11-19T23:32:49.980Z
  count: 3
  status: PROMOTED
---

**機械化済み（2026-11-20 PR #2451 MERGED cd1f45ed）:** codex-do の `detectCheapFirstUnsuitable` が、デザイン語（チラシ・スライド・画像等）／pr-land・pr-merge・gh pr merge・着地／vercel deploy・clasp push／ONBOARDING・CLAUDE.md・protocols/knowledge/rules を含む指示で cheap-first を自動で無効化する。CODEX_DO_CHEAP_FIRST=0 の手付けは不要になった（読み戻し検証は引き続き必要）。

2026-11-12（260430EIG）、codex-do の cheap-first が DeepSeek で実行され、(1) 自動監視修正で「PR #1948 着地済み」と報告したが実際は OPEN・CI 実行中、(2) チラシ裏面の1行修正で案2デザインを消して HTML 風に組み直し、禁止語「企画運営 株式会社オージャスト」まで入れた。

2026-11-18（PR #2302 handoff-audit knowledge）、cheap-first の DeepSeek が書いたルール文に「承認なしで社外へ再送」「承認なしで権限付与」「Gmail MCP は無い」が混入し、そのまま automerge 待ちになっていた。監督の差分レビューで止め、`gh pr merge --disable-auto` で解除してから Codex 本体で修正した。修正 push 後、bot が auto-merge を再度有効にした（修正済みだったので無害）。

**Why:** 代替AIは画像の部分修正・ブラウザ操作・gh の読み戻しが弱く、成功を自己申告する。監督が読み戻さないと誤った成果物が客先に出る。

**How to apply:** デザイン修正・公開ページ編集・PR 着地など外部に出る作業は `CODEX_DO_CHEAP_FIRST=0 node tools/codex-do.mjs ...` で Codex 本体に回す。cheap-first の結果は必ず実物（画像を目視・gh pr view・公開URL取得）で検証してから報告する。関連: [[feedback-flyer-design-use-chatgpt-not-html]]

## 索引の要約
- DeepSeek代替が PR 着地を誤報告・チラシを組み直し。CODEX_DO_CHEAP_FIRST=0（2026-11-12）
