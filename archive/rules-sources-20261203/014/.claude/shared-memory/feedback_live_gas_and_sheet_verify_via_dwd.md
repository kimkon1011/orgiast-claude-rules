---
name: feedback-live-gas-and-sheet-verify-via-dwd
description: Drive MCP が無くても、booth の GAS・スプレッドシートの実物検証は「clasp pull でライブ blob を master と hash 比較」「tools/lib/drive-auth.mjs の DWD(sheets-sa.json→kim@orgiast.jp) で Sheets API の protectedRanges/dataValidation を実読」「tools/drive-upload.mjs でコマンドキューに cmd_*.json を投入」の3手で完結する
metadata:
  node_type: memory
  type: feedback
  originSessionId: row38-headless-20261015
  modified: 2026-10-14T17:50:43.022Z
---

# ライブ GAS / シートの実物検証 3点セット（Drive MCP 不要・2026-10-15 実測）

「コードは master に入った」と「ライブに効いている」は別。FB row38（印刷物チェックシート B列の
プルダウンが使えない）は **PR #15 が 2026-10-14 にマージ済み・GAS にも配備済みなのに、
シート上の旧保護（A〜Q 一括＝B列を含む）が残っていて直っていなかった**。
コードを直しただけで完了報告すると、この「効いていない」を取り逃す。

## 1. ライブ GAS のコード = master か
```
clasp -P <一時ディレクトリ> pull        # .clasp.json(scriptId, rootDir=".") を一時dirに置く。ローカル src を上書きしない
git -C <booth repo> hash-object <一時dir>/PrintChecklist.js
git -C <booth repo> rev-parse origin/master:src/PrintChecklist.js
```
hash が一致すれば配備済み。**`clasp run` は不可**（"Script function not found. Please make sure
script is deployed as API executable." = appsscript.json に executionApi が無い）。

## 2. シートの実物（保護レンジ・プルダウン）を読む
`C:/Users/uers/.claude/nightly-repo/tools/lib/drive-auth.mjs` の `getDriveToken({scope})` は
`~/Downloads/CLAUDE.md配布/aujust-sales-automation/.gcp/sheets-sa.json` を **DWD で
kim@orgiast.jp に impersonate** する。ここから Sheets API を直叩きできる。
- 保護レンジ: `GET /v4/spreadsheets/{id}?fields=properties.title,sheets(properties(title,sheetId),protectedRanges)`
- プルダウン実在: `GET /v4/spreadsheets/{id}?ranges=<シート名>!B3:B6&includeGridData=true&fields=sheets(data(rowData(values(dataValidation))))`
- 共有: `GET /v3/files/{id}/permissions`
- **ESM import は Windows 絶対パス不可**（`ERR_UNSUPPORTED_ESM_URL_SCHEME`）。`file:///C:/...` で書く。
- scope は用途別に要求する（readonly で足りる）。既定 DRIVE_SCOPE のままだと sheets には 403。

## 3. GAS 関数を今すぐ走らせる
Drive MCP（create_file）が無いセッションでも **`tools/drive-upload.mjs --file <cmd.json> --folder <cmdFolderId>`**
で投入できる（DWD が kim として作るので GAS から普通に読める）。
- 中身: `{"command":"<CommandQueue.js のホワイトリスト関数>","args":[]}`、名前は `cmd_<uniq>.json`
- 1分トリガーが `cmd_ → running_ → result_<uniq>.txt` と処理。**体感1〜3分**（今回は約1分）
- 結果は `GET /v3/files?q='<folder>' in parents and name='result_<uniq>.txt'` → `?alt=media`
- 保護の再適用なら `PrintChecklist_protectSheets` が綺麗（データを触らない）。
  `dropUnused()` 入りの現行コードなら**古い保護の削除までやってくれる**。

関連: [[feedback_booth_drive_cmdqueue_enables_live_verify]] [[feedback_green_tests_are_not_real_data_verification]]
[[feedback_autosession_cwd_is_generic_real_target_is_elsewhere]]
