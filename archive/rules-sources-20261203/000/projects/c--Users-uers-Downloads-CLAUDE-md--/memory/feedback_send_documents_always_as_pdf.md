---
name: feedback-send-documents-always-as-pdf
description: 社外へ送る資料（提案書・見積書・企画書・報告書など）は毎回 PDF にして添付する。Sheets/Docs/xlsx のリンクや原本ファイルのまま送らない（全PC・全アカウント共通）
metadata:
  node_type: memory
  type: feedback
  originSessionId: dbf85a60-aa8f-47e8-8679-f5b3f95df2d8
  modified: 2026-10-28T11:24:05.950Z
---

社外の相手にメールで送る資料は、**毎回すべて PDF にして添付する**（kim 2026-10-28 指示・全PC・全アカウント・全 Claude Code）。

- 対象: 提案書・企画書・見積書・請求書・報告書・仕様書など、相手に読ませる資料すべて
- スプレッドシートの見積は、顧客向けの書式で PDF 化する（Sheets export の `format=pdf&gid=<見積シート>`、または HTML→`html-to-pdf.mjs`）。社内用の原価列・社内メモが入ったシートは出力しない
- Google Sheets / Docs / xlsx / pptx のリンクや原本ファイルを、そのまま送らない
- 下書き作成時に添付を確認する（`gmail-search.mjs --query "in:drafts to:<宛先> has:attachment filename:pdf"`）

**Why:** 新興機械工業様（270621SIN）への送付で、提案書だけ PDF 添付にし、見積は提案書内のページで済ませようとした。kim から「見積は pdf で。毎回送る資料は pdf にするようにして」と指示された。
**How to apply:** 社外メールの下書きを作る前に、送る資料を全部 PDF にそろえる。見積シートが他案件のひな形のまま等で使えない場合は、HTML で顧客向け見積書を組んで PDF 化する。関連 [[reference-seisaku-team-gmail-draft-route]] [[feedback-booth-proposal-show-second-time-price]]
