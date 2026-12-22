---
name: feedback-sheet-full-writeback-destroys-formulas
description: getValues→setValues でシート全体を書き戻す設計は、エラー表示を文字列として焼き付け・配列数式のスピルを潰す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 73b644d1-509d-4528-a327-6b09095f239f
  modified: 2026-08-16T08:23:50.378Z
  count: 2
  critical: true
  status: PROMOTE
---

**シート全体を `getValues()` で読んで `setValues()` で書き戻す**バッチは、次の2つを不可逆に壊す。GAS でも Sheets API でも同じ。

1. **エラーの焼き付き**: エラー表示中のセルは `getValues()` が `"#REF!"` `"#ERROR!"` 等の**文字列**を返す。それをそのまま書き戻すと、数式でもエラーでもない**ただのテキスト**として固定され、原因を直しても二度と回復しない。
2. **スピル潰し**: 横に展開する配列数式（`importrange` など）の展開先セルは `getValues()` では**実値**に見える。書き戻すとリテラルになり、次から数式が展開できず `#REF!`（「配列結果は展開されませんでした」）になる。

**Why**: 案件一覧マスター GAS の `periodExecProjectList → exportToProjectList` が 1470行×90列を毎回丸ごと `setValues` していた。20分の時間切れで未処理だった行も同じ配列に載るため、エラー26セルが焼き付き、I列の `=importrange(indirect("E"&row()),indirect("F"&row()))` が6行で潰れた（2026-08-16 実測）。さらに `setValues` は行を削除しないので、行数が減った回は**末尾に前回の残骸**が残り、同一案件が最大30行に増殖していた。

**How to apply**:
- 書き戻す配列は**書く前にサニタイズ**する。エラー表記で始まる文字列セル（数式でないもの）は `""` にする。
- 配列数式が入る列は、その行の展開先レンジを `""` にして**空きを確保**する。値と数式を同じレンジで二重管理しない。
- `setValues` 後は `getLastRow()` と書いた行数を比較し、**余剰行を削除**する（暴走防止に上限ガードを付ける）。
- そもそも「処理したブロックだけ書く」設計にできないか先に検討する。全面書き戻しは編集履歴も汚す（値が変わっていなくても実行者名で「置き換えました」が全セルに残り、人間の変更と区別できなくなる）。

関連: [[project-ankenlist-duplicate-rows-2026-08]] [[feedback-execute-verify-before-done]] [[feedback-gas-formula-cache-recalc]]
