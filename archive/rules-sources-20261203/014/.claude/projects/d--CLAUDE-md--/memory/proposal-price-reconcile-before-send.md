---
name: proposal-price-reconcile-before-send
description: 提案書PDFの金額・承認依頼文の金額・正本の積算を送信前に3点突き合わせる。GridBeyondでPDFが旧v2積算のまま承認依頼文だけ11/06積算で食い違っていた
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2276036b-fc58-408a-b2c0-fbebde55e09e
  modified: 2026-11-18T05:13:41.409Z
---

GridBeyond送付直前(2026-11-18)に、承認依頼・草案Docは「11/06積算 約215/248/296万円」と書いていたが、添付予定PDFは旧v2積算（241.6/260.3/281.6万円）だった。kim は「送って」と承認していたが、金額が食い違ったまま送る寸前だった。止めて確認し、kim が「B（11/06積算）、2回目の金額も」と決めて全ページ差し替えて送信した。

**Why:** 社外送信は取り消せない。承認文面とPDF実物の金額が別物だと、kim の承認が無効になる。
**How to apply:** 承認依頼を出す前に、PDF本文（pdftotext）の金額・草案の金額・積算の正本を機械的に突き合わせ、一致を承認依頼に書く。金額を差し替える時は初回だけでなく2回目・累計・割引率・注記（p5/p6-8/p10/p11/p12）まで全部直し、旧金額が0件であることをPDF全文検索で確認する。
関連: [[approval-request-must-include-deliverable-urls]] [[sent-pdf-broken-images-check]]
