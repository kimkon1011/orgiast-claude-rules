---
name: feedback_gas_sheet_pasted_image_unreadable
description: GAS の OverGridImage に getBlob() が無く、シートに貼った画像はスクリプトから読めない（画像アップは HTML ダイアログ経由にする）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 485c59dc-7643-4210-865d-c2c48ac9c742
  modified: 2026-08-21T07:16:15.668Z
---

Google スプレッドシートに **Ctrl+V で貼った画像（over-grid image）は Apps Script から中身を読めない**。
`sheet.getImages()` は取得できるが、返る `OverGridImage` に **`getBlob()` が存在しない**
（実測 2026-08-21: `TypeError: images[k].getBlob is not a function`、`typeof img.getBlob === 'undefined'`）。
`getAnchorCell()` / `remove()` は使える。`getUrl()` は URL 挿入した画像以外は null。

**Why**: 「シートにスクショを貼る → ▶ で送信」という一番自然な UX を設計して実装まで通したが、
実機で画像が 0 枚になった。Sheets API v4 にも浮動画像は出てこないため、この経路は原理的に塞がっている
（XLSX export を `Utilities.unzip` して `xl/media/*` を漁る裏技はあるが、シート↔画像の対応付けが
`xl/drawings/*.xml` 解析頼みで脆く、対象 SS 全体を落とすため実用にしない）。

**How to apply**:
- シートから画像を集める設計を採用しない。**画像アップは HtmlService のモーダルダイアログ**にする
  （`document.addEventListener('paste')` で `clipboardData.items` から image を取り、
  `FileReader.readAsDataURL` → base64 で `google.script.run` に渡す。Windows のスクショ Ctrl+V が主用途）。
- それでも `getBlob()` を try/catch で呼び、失敗数を `unreadable` として数えて**利用者へ案内する**
  （将来 API が増えたら自動で拾える + 貼った本人に「ここでは送れません」と伝えられる）。
- **読めなかった画像をシートから消さない**。「送信後に貼り付け画像を掃除する」実装は、
  送れていない画像を黙って捨てる＝報告者の資料喪失になる。消すのは実際に保存できた分だけ。
- セル内画像（挿入→画像→セル内）は `CellImage.getContentUrl()` から取れる可能性があるが、
  Ctrl+V では作られないので手数が増える。ダイアログの方が速い。

関連: [[project_booth_app_feedback_and_learning_loop]] [[project_feedback_widget_standard_package]]
[[feedback_execute_verify_before_done]]（この件も「実機で1回動かす」まで発覚しなかった）

## 索引の要約
- OverGridImageにgetBlob()無し。画像アップはHTMLダイアログ+Ctrl+V
