---
name: designer-fee-read-all-tabs-first
description: 料金・単価の見直しは管理表の全タブ（既存ルールの「シート2」）と支払い記録まで読んでから案を作る（Reブースデザイナー費で見落とし・11/17）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7e95505f-497d-41cc-8b40-2691c7194736
  modified: 2026-11-17T04:25:59.457Z
---

料金・単価の改定案を作るときは、元データのスプレッドシートを **全タブ** 開き、既存の料金ルールが書かれたタブ（デザイナー様案件管理表 `1wSC43hPKE1B7MLSBs0RdGOnA27aZkk4lRLdX1wvvkMY` の「シート2」に現行のデザイナー費ルールがある）と、請求書・支払い記録まで突合してから出す。

**Why:** 2026-11-17、Reブースのデザイナー依頼費の料金表を「デザイナー様用」タブ約30件だけで作り、シート2の現行ルールを見落とした。kim に「今までの案件情報をすべて読み込んだか？」と聞かれて発覚。さらに管理表の記録額を「実際に払った額」と書いてしまった。

**How to apply:** 着手時に `get_spreadsheet` で全タブ名を取得し、全部読む。「記録額」と「実支払額」を分けて書く。根拠の範囲（何件・どのタブ・何を読んでいないか）を報告に明記する。[[booth-proposal-must-use-knowledge-equipment-height]]
