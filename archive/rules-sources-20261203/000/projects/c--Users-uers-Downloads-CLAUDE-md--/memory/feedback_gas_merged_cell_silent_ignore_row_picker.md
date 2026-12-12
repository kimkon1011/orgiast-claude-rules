---
name: feedback-gas-merged-cell-silent-ignore-row-picker
description: シートに1行ずつ書くGASは、日付セルの読み戻し比較とsilent ignoreで落ちる。DateはformatDateで正規化、書いた直後に読み戻して行を確定させる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 432772ec-abdb-4ef6-a07b-332117cd8971
  modified: 2026-08-19T09:25:48.549Z
---

シートの「空き行を探して1行ずつ書く」処理は、**書いた直後にその行を読み戻して成功を確認してから次の行へ進む**。そして **read-back の比較で日付セルを `String(getValue())` してはいけない**。

**Why (2026-08-19 ブース制作アプリ 手配物リスト機能 `Phase_ProcurementRequest_generate` で実測):**
- **確定した真因**: `setValue('2026-09-05')` は書式自動のセルで **Date に変換され**、`String(Date)` が英語表記 `Sat Sep 05 2026 00:00:00 GMT+0900` になる。read-back の文字列比較も「数字だけ抜いて比較」も落ち、**1行目の書き込み直後に必ず throw** して機能が丸ごと使えなかった（実行2回分を溶かした）。Node で9ケースの比較テストを書いて再現・修正確認した。
- **もう一つの警戒点**: GAS の `setValue` は結合セルの非左上セルで **例外を投げずに無視される**。「F列が空なら空き行」方式の行選択は、無視された行を永久に返し続けて全件が1行に上書きされ得る（このケースでは結果的に発生しなかったが、873行の運用シートでは十分起こる）。

**How to apply:**
- **日付の read-back 比較は `Utilities.formatDate` で正規化してから**。`value instanceof Date` なら `yyyyMMddHHmmss` に、文字列なら数字のみ抽出。表示書式で `yyyy/MM/dd HH:mm:ss` が `yyyy/MM/dd` に丸められることがあるので **前方一致も許容**する。
- 空き行を返す関数には **使用済み行の集合を渡し、同じ行を二度返さない**。
- 候補列の結合行は `range.getMergedRanges()` を **範囲全体に対して1回だけ**呼んで除外する（行ごとに `isPartOfMerge()` を呼ぶと数百行で時間切れ）。
- 書き込み直後に `flush()` → 読み戻し、不一致なら**その行を候補から外して次の行で書き直す**（数回リトライ）。**1件の失敗で全体を throw しない**。
- 数百行のシートを1セルずつ `getRange().getDisplayValue()` で走査しない。**範囲まとめ読み1回**にしないと6分制限を超える。

関連: [[feedback_execute_verify_before_done]] [[feedback_sheet_full_writeback_destroys_formulas]] [[project_booth_procurement_request]]
