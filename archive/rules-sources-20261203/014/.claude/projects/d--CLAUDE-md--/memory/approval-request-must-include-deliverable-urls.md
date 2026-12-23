---
name: approval-request-must-include-deliverable-urls
description: 承認・確認依頼には承認対象の成果物（梅竹松パース・提案書・見積・メール草案）の実物Drive URLを同じ行に載せる。user に探させない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2276036b-fc58-408a-b2c0-fbebde55e09e
  modified: 2026-11-15T07:57:42.337Z
---

承認依頼の最終メッセージに、承認対象の成果物ごとの実物URL（Drive・authuser=kim@orgiast.jp・kim編集権限付与済み）を同じ行に必ず載せる。

**Why:** 2026-11-15 GridBeyond案件で、梅・竹・松のどれを載せるか等を承認依頼したが、パース画像・提案書PDFのURLが無く草案DocのURLだけだった。kim が探す羽目になり、「言われなくても手間をかけさせるな。全プロジェクト・全PC・全アカウントに適用」と指示された。既存の deliverable-drive-link-gate は【最終まとめ】②③しか見ず素通りした。

**How to apply:** 承認文を書く前に、各選択肢・成果物の URL を Drive から実測で取得し、権限を読み戻して、同じ行に書く。指摘される前に自己点検する。ゲート拡張は PR 化済み（Codex委譲、レビュー待ち）。関連: [[booth-proposal-output-pdf-not-html-artifact]]。
