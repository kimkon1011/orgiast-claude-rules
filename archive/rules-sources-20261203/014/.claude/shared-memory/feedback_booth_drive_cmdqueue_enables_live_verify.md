---
count: 2
name: feedback-booth-drive-cmdqueue-enables-live-verify
description: ブース制作アプリは clasp run(Apps Script API)無しでも、Drive cmd queueフォルダにJSONを置くだけでGAS関数をライブ実行・結果読み取りできる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 46d638fe-12cb-4a8a-8b23-69b67b7026b7
  modified: 2026-09-06T05:26:45.060Z
---

# `clasp run` が使えなくても、Drive の cmd queue で GAS 関数をライブ実行できる

[[project_booth_exec_panel_percase]] の memory は「`clasp run` は Apps Script API 実行権限未許可で
失敗する（管理者 の手作業が要る）」としていたが、これは **clasp 経由の話に限った制約**で、
このアプリ自体が持つ **コマンドキュー機構（`src/CommandQueue.js`）を使えば Claude だけで
ライブ実行・結果検証が完結する**。2026-09-03 に実測。

## How to apply
- Drive フォルダ `1W9uuMTPO_rduhD3l2a7eLxuU0bngRjPz`（`claude-booth-cmds`）に
  `mcp__claude_ai_Google_Drive__create_file` で `cmd_<uniq>.json` を作る
  （`contentMimeType: application/json`, `disableConversionToGoogleType: true` 必須。
  変換させると GAS の `getBlob().getDataAsString()` が読めない）
  - 中身: `{"command":"<CommandQueue.js の _cmdQueue_commands() に登録済みの関数名>","args":[...]}`
  - `Admin_installTriggers` や `Panel_backfillResultLinks` など、ホワイトリストにある関数は
    **何でも**これで呼べる。未登録なら `{ok:false, error:"unknown command", available:[...]}` が返る
- `processCommandQueue` が毎分実行され、`cmd_*.json` を trash → `running_<uniq>.txt` →
  `result_<uniq>.txt` の順で処理する。**体感1〜3分**（1分トリガーの起動タイミング次第でブレる）
- 結果は `mcp__claude_ai_Google_Drive__search_files`（`title = 'result_<uniq>.txt'`）→
  `read_file_content`。**作成直後は `fileContent` が空文字で返ることがある**
  （Drive 側のインデックス反映ラグ）。1回リトライすれば読める
- セル単位の実測確認は `_debug_readCellsBySs(ssId, sheetName, a1Range)` が最も素直
  （シート名は絵文字含め完全一致で渡せる。gid ではなく名前で通った）
- 標準の「5分を超えるポーリング禁止」ルールと両立させるには、**待ち時間中に他の実装/レビュー作業を
  挟んで検査コマンドを"ついでに"チェックする**運用にする（単独 sleep は harness に block される）

## 🔴 このキューは「静かに止まる」ことがある（2026-09-06 実測）

**この経路を検証手段として当てにする前に、まず生きているか確かめること。** 2026-09-06 に
`CostRollup_rebuild` を投入したところ、**18分間まったく拾われず、`running_` マーカーすら
作られなかった**（= `processCommandQueue` が cmd に到達していない）。エラーも出ないので
「まだ実行中」と区別がつかず、そのまま待ち続けると時間を溶かす。

- **生存判定は `running_<uniq>.txt` の有無で行う**。1〜2分待って running が出ないなら、
  それは「遅い」のではなく「到達していない」。結果ファイルだけを見て待つと判別できない
- **mimeType は原因ではない**。`text/plain` と `application/json` の両方で同じく0件だった
  （上の "必須" は結果読み取り側の話で、拾われない件とは別）
- トリガーは存在していた（`_debug_listTriggers` に `processCommandQueue` (CLOCK) あり）。
  つまり**「トリガーが登録されている」は「動いている」の証拠にならない**
- 原因は未特定。`clasp logs` は `GCP project ID is not set` で使えないので、
  詰まったら Apps Script エディタの実行数ログを見るしかない
- **止まっている間に「実装済みだから完了」と判定してはいけない**。実行証跡が取れないなら
  未検証のまま残す（[[feedback_green_tests_are_not_real_data_verification]]）

関連: [[project_booth_exec_panel_percase]] [[feedback_gas_command_queue]]
[[feedback_green_tests_are_not_real_data_verification]]
