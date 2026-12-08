---
name: reference_gdoc_editor_command_queue
description: Google Docの本文をURL不変でその場編集するGASツール orgiast-gdoc-editor（Driveコマンドキュー）。SCRIPT_ID/フォルダ/editDoc契約
metadata: 
  node_type: memory
  type: reference
  originSessionId: 7a8028f9-b5e5-43c9-9282-c5ae5ebfd9d3
  modified: 2026-08-30T11:26:50.723Z
---

Claude が **kim の Google Doc を URL を変えずにその場で編集**する恒久ツール。Driveコマンドキュー方式GAS。2026-08-30 構築・実働検証済（1H1TZti の死にリンクを in-place 修正できた）。旧来「Drive MCP は既存Docの本文を編集できない」制約（[[feedback_never_trash_docs_with_shared_urls]]）をこれで解消。

**構成**
- SCRIPT_ID: `1q8WO2blGEtMZ7uWOiJDO3TC8EzuswWASIHxM56qI5gL1liWcsDzcxqV9`
- エディタ: https://script.google.com/a/orgiast.jp/d/1q8WO2blGEtMZ7uWOiJDO3TC8EzuswWASIHxM56qI5gL1liWcsDzcxqV9/edit
- ローカル: `C:\Users\uers\Downloads\orgiast-gdoc-editor-gas`（clasp管理・git init済／`clasp push -f`で更新）
- CMDフォルダ: `claude-orgiast-gdoc-editor-cmds` = `1mlaP6t9FSl4w--Z1TQklkPmZ4HPx-yvS`（Script Property CMD_FOLDER_ID にも保持）
- 1分トリガー `processCommandQueue`（LockService + 即時setTrashed＝並走安全）。ホワイトリスト `_COMMANDS_` に載る関数のみ実行可（editDoc / ping）。
- kim の初回OAuth同意（setupOnce ▶）は 2026-08-30 完了済み。再セットアップ時のみ再同意。

**使い方（Claude側・人手ゼロ）**
1. `cmd_<uniq>.json` を CMDフォルダに投入：Drive MCP `create_file`（parentId=フォルダ, contentMimeType `application/json`, **`disableConversionToGoogleType:true`** ← これが無いとDoc化してGASが読めない）
2. 〜1分待つ（背景sleepで待機、ポーリング乱発しない）
3. 検証は **対象Docを read_file_content して実際に変わったか**を見る（result_*.txt より確実）。result_<uniq>.txt もフォルダに書き戻る。

**cmd JSON 形式**
```json
{ "fn": "editDoc", "args": {
  "docId": "<DocのID>",
  "replacements":     [{ "find": "旧文字(リテラル)", "replace": "新文字" }],
  "linkReplacements": [{ "oldUrl": "旧URL", "newUrl": "新URL" }]
}}
```
- `replacements` = body.replaceText（find は内部で正規表現エスケープ／リテラル一致）。**表示テキストだけ**直る。
- `linkReplacements` = ハイパーリンクのURL属性を setLinkUrl で張替。**リンクの飛び先**を直すにはこちら必須。
- **重要**: Google Docの自動リンクは「表示文字」と「リンク属性」が別。URLを完全に直すには両方指定する（表示だけ替えるとクリック先が旧URLのまま残る）。
- v1制限: 表(テーブル)内テキストは linkReplacements の対象外（body.editAsText 走査のため）。全文差し替え(setBody)や insert 系は未実装＝必要になれば Setup.gs に関数追加＋ホワイトリスト登録＋clasp push。

**関連**: [[feedback_gas_command_queue]] [[feedback_gas_cmdqueue_concurrent_safe]] [[feedback_drive_filename_is_metadata_not_body]]
