---
name: deliverable-gate-approval-block-false-positive
description: deliverable-drive-link-gate は③の後の【kim 確認用の全文】のメール本文行まで③扱いし「添付」「提案書」でURLなしと誤判定、Stop差し戻しが無限ループする（2026-11-10）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1f988a9e-0543-40d8-abd1-16011f162b1f
  modified: 2026-11-10T02:42:25.397Z
---

tools/deliverable-drive-link-gate.mjs の summaryUnits は ③ の区間を「空行＋`- **この後の自動進行:**` 形式の行」まで続ける。末尾3行を太字形式で書かないと、承認ブロックの「> …添付してお送り…」等の本文行が③の項目扱いになり、URL が無いとブロックされ続ける。

**Why:** 新興機械の差し替えメール承認で同じ差し戻しが5回続いた。

**How to apply:** 承認ブロックのメール本文は全体を『』で囲む（stripQuoted が『…』の中身を除外する）。恒久策はゲート側で【…確認用の全文】以降を③から外す修正（未実施・要PR）。
