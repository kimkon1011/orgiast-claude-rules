---
count: 2
name: feedback-bihin-sheet-k-column-never-write
description: 備品管理表（全体）「備品在庫管理表」K列（現在在庫数）は ArrayFormula 列。何も書かない。在庫数は E列
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1329e6d7-96cf-4599-9191-0273390542f6
  modified: 2026-10-23T04:46:57.491Z
---

備品管理表（全体） ID `1QCW86DIri6nryqheFKw8Cr6e9Ce0YRV6FvFFW0zqBnc`（I は大文字アイ）の「備品在庫管理表」K列は、K4 の `=ArrayFormula(IF(E4:E="","",E4:E-J4:J))` が展開する列。K5 以降に値を1つでも入れると #REF! になり、全備品の在庫表示が消える。

**Why:** 2026-10-22、Claude が `update_values` で `C4194:N4194` を一括で書いて K に "1" を入れ、事故になった（古川未歩さんから 2026-10-23 に依頼）。
**How to apply:** 在庫数は E列「倉庫在庫数」に入れる。K を跨ぐ書き込みは C:J と L:N に分けるか、K 位置を null にする。PreToolUse の `bihin-kcol-gate`（orgiast-claude-rules/tools）が機械的に止める。行追加のパターンは [[project-pc-inventory-sheet]] も参照。
