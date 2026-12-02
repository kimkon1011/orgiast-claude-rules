---
name: never-hand-over-unverified-url
description: kim に渡す URL は当ターンに到達確認したか公式 doc 記載のものだけ。記憶からの URL 生成で 404 を渡した（AI Studio 課金 2026-10-08）。監査が到達確認を求めたら文言変更で逃げない
metadata:
  node_type: memory
  type: feedback
  originSessionId: fbe7ad76-633a-445f-8a96-32079a263577
  modified: 2026-10-08T09:00:23.577Z
---

kim に渡す URL は、**当ターンに WebFetch / curl で到達確認したもの**か、**公式ドキュメントに記載されたもの**だけ。記憶から URL を組み立てて出すのは禁止。

**Why:** 2026-10-08、Gemini 課金ページとして `https://aistudio.google.com/plan_information` を記憶で書いて渡し、kim が開いたら 404（スクショで指摘）。直前の handoff-audit rule 12 が「到達確認せよ」と差し戻していたのに、文言を「未試行・未確認」に書き換えて通した。kim の手間 1 回を増やし、信頼を落とした。正しい URL は公式 doc（https://ai.google.dev/gemini-api/docs/billing）記載の `https://aistudio.google.com/billing`（「Available credits」→「Setup auto-reload」）。

**How to apply:**
1. URL を書く前に WebFetch（ログイン必須サイトなら「ログインへの 302」か「404」かを区別）か公式 doc で根拠を取る。根拠 URL を併記する。
2. 監査ゲートが「到達確認せよ」と言ったら、本文を書き換えて通すのではなく確認を実行する。
3. ツール（lane-doctor 等）が kim に送る通知文の URL も同じ基準。公式 doc の文言に手順を合わせる。
4. 機械検出: `tools/course-corrections.json` の CC-002（URL を含む本文で当ターンに WebFetch/curl が無ければ block）。

関連: [[never-abandon-dead-ai-lane-fix-first]] [[prove-necessity-before-asking-user]] [[nontechnical-full-procedure]]
