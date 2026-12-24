---
name: feedback_itemlist_need_qty_required
description: 実施計画書アイテムリストは品名があっても「現場必要数」が空なら倉庫は用意しない。チェック時は必要数の空欄・出荷依頼数0を必ず拾う
metadata:
  node_type: memory
  type: feedback
  originSessionId: f133f69f-dc15-4fc3-bdb1-0dd8fc37e22c
  modified: 2026-10-05T04:26:52.056Z
---

実施計画書の「アイテムリスト」シートは、品名が載っていても **現場必要数（J列）が空なら用意されない**（kim 2026-10-05）。シート1行目にも「↓倉庫はここの数量しか見ません！」とある。現場必要数が入っていても倉庫出荷依頼数（K列）が0のままなら、倉庫からは出荷されない。

**Why:** テンプレートの汎用行（PAセット・投光器・救急セット等）は品名だけ並んでいるので、「リストにあるから手配済み」と誤読しやすい。

**How to apply:** アイテムリストをチェックするときは品名ではなく、現場必要数と出荷依頼数を見て判定する。読み取りは Sheets API（drive-auth.mjs の getDriveToken に scope spreadsheets.readonly）で `'アイテムリスト'` を直接取る。Drive MCP の read_file_content は先頭の task シートしか返さない。関連: [[project_kuraray_tainai_beer_party]] [[reference_orgiast_owned_pa_gear]]
