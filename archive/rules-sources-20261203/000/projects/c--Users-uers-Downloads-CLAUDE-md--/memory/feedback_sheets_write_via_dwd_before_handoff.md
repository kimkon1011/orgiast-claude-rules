---
name: feedback-sheets-write-via-dwd-before-handoff
[REDACTED]
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7fe95e12-1745-4b4a-a2e1-7a876680f680
  modified: 2026-10-13T11:15:06.567Z
---

2026-10-13 クラフトフィックス請求書チェックで、シートの修正・確認依頼を百瀬さん/kim に手渡す案を出した後、kim の「Claude codeから追記して」で Claude 自身が DWD 経由で突合表に追記できた（values:append 200、read-back 一致）。

[REDACTED]

**How to apply:**
- シートへの追記・修正を人に頼む前に、scratchpad に小スクリプトを書き DWD で書き込みを試す（kim 所有シートは即可。他人所有・顧客向け請求書は書き換え前に kim の同意を取る）
- 書いたら必ず sheet-read.mjs --range で read-back
- ツール場所: `C:/Users/uers/Downloads/CLAUDE.md配布/sheet-read-work/tools/`（orgiast-main/tools/sheet-read.mjs は存在しなかった）

関連: [[verify-large-google-sheets-read-truncates]] [[project-craftfix-offset-ledger]]
