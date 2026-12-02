---
status: PROMOTE
count: 3
name: feedback-grep-whole-tree-before-deleting-shared-const
description: GAS など全ファイル共有グローバルの定数を削除・改名する前に、識別子をリポジトリ全体で grep して参照元を洗う。対象ファイル内だけで確認すると他ファイルが ReferenceError で壊れる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7b9d8b8f-58cf-4c03-ae0f-ac5d8339fbf1
  modified: 2026-10-12T16:33:22.901Z
---

GAS は全ファイルが1つのグローバルスコープで動くため、あるファイルのトップレベル `const`/`var` を別ファイルが参照していても普通に動く。2026-10-13 の T10 で `SALES_CTX_TOKEN_DEFAULT`（ClientContext.js 定義）を削除した際、同じ定数を参照していた `MailAttachments.js` と `MeetingLink.js` を壊した。対象3ファイル内の grep しかしていなかったのが原因。

**Why:** 秘密値のリテラルが1ファイルにしか無くても、識別子の参照は複数ファイルに跨る。「直書きは3箇所」という数え方は代入箇所の数であって参照箇所の数ではない。
**How to apply:** 共有グローバルの削除・改名の前後で `grep -rn "<識別子>" src/`（対象ファイル限定にしない）を通す。回帰テストは対象ファイルだけでなく **src/ 全体を走査**して「削除済み識別子の残存参照」と「秘密らしき直書きリテラル（引用符で囲まれた32文字以上hex／UUID全体）」を検出する形にする。[[project_cr_pc_sales_booth_handover]]

## 索引の要約
- GASは全ファイル共有スコープ。参照元をsrc/全体で洗う
