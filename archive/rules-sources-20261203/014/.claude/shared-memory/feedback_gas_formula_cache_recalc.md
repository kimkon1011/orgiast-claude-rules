---
name: feedback-gas-formula-cache-recalc
description: GAS で setValue 後に数式が #REF! のままになる時の再評価方法。range.setFormulas は使うな
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f4748d69-fba3-4ec3-8b97-c9c513a5987f
---

# 数式エラーキャッシュは「数式セルだけ個別に setFormula」で再評価

**ルール**: Apps Script で `setValue` してもセル数式が `#REF!`/`#NUM!`/`#VALUE!` のままになる時は、対象範囲内の **数式セルだけ** を個別に `setFormula(getFormula())` で書き戻すと強制再評価される。`SpreadsheetApp.flush()` だけでは不十分。**範囲一括 `range.setFormulas(formulas)` は使うな** — 非数式セルに空文字が書かれてテキストラベルが消える。

**Why**:
- 2026-05-30: ブース制作アプリ Phase1_Schedule で summary シートの D5/D13/D19 に値を書いた後、スケジュールシートの `=summary!D19` が `#REF!` のまま変化しなかった。検証: 該当セルを `clear() → setFormula(origFormula)` すると `#REF!` → `46170`(date serial) に解消。Sheets は数式エラーを一度キャッシュすると参照先の値が変わっても再評価しない
- 2026-06-02: 同じ Phase1_Schedule で `range.setFormulas(formulas)` 一括版を使っていたところ、row 1 の "開催日"/"内容"/"作成日" テキストラベルが全部消えた。`getFormulas()` は非数式セルに対して `""` を返す → `setFormulas` で `""` を書く → 元の文字列値を上書き削除する

**How to apply（正しい版）**:
```js
function _forceRecalcFormulas(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return;
  const range = sheet.getRange(1, 1, lastRow, lastCol);
  const formulas = range.getFormulas();
  for (let r = 0; r < formulas.length; r++) {
    for (let c = 0; c < formulas[r].length; c++) {
      const f = formulas[r][c];
      if (f) {
        try { sheet.getRange(r + 1, c + 1).setFormula(f); } catch (e) {}
      }
    }
  }
  SpreadsheetApp.flush();
}
```

- `Sheet.copyTo(otherSpreadsheet)` で複製した数式が即時に `#REF!` 状態でキャッシュされる現象は典型。参照先シートを後から作っても自動再評価しない
- `setRecalculationInterval()` は周期設定であり一回限りの強制再評価には使えない
- パフォーマンス: 数式セルが多い場合は遅い。しかし正確性のため一括版は禁止

**Related**:
- [[project-booth-production-app]] — Phase1_Schedule で適用
- [[feedback-orgiast-bound-scripts-clasp]] — テンプレシートを別 workbook へ copyTo した時の典型問題

## 索引の要約
- [[feedback_gas_merged_cell_silent_ignore_row_picker]] [[feedback_sheet_full_writeback_destroys_formulas]] [[feedback_gas_scope_addition_suppresses_onopen]]
