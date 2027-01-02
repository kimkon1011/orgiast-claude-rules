---
name: feedback_gas_ui_menu_headless_test_split
description: GASカスタムメニュー関数はgetUi()/getActiveRange()依存部分と処理本体を分離すれば、コマンドキュー経由でuser操作なしに実データテストできる
metadata:
  type: feedback
  originSessionId: a5bdbee4-7df4-4b09-8f41-fc9f4b8c4602
  modified: 2026-09-08T14:13:38.720Z
---

**GASのカスタムメニュー項目(`onOpen()`から呼ばれる関数)を新規実装したとき、`SpreadsheetApp.getUi()`/`getActiveRange()`を使う「UI確認・選択範囲取得」の部分と、実際にデータを読み書きする「処理本体」を最初から分離して書く。** 処理本体は行番号などの明示引数を受け取り、UI呼び出しに一切依存しない純粋な関数にし、戻り値でも結果を返す(ui.alertでその場に出さない)。UIラッパー(メニューから直接呼ばれる方)は選択範囲を読んで処理本体に渡し、戻り値をui.alert()で表示するだけの薄い層にする。

**Why:** `getUi()`/`getActiveRange()`はSheetsの対話UIセッションが無いと即エラーになるため、GASの実行制限(`clasp run-function`不可、Workspaceポリシー)と合わさって「ボタンを実際に動かして検証する」手段がuserの手クリックしか無くなる。案件一覧マスターで「選択行を今すぐ更新」ボタンを追加した際、最初はUI依存のまま書いてしまい、verify-before-doneゲートに「実行してテストした痕跡がない」と止められ、handoff-investigation-gateにも「調査不足」で止められた。処理本体を分離して`_COMMANDS_()`ホワイトリストに追加したところ、Driveコマンドキュー経由でuser操作ゼロのまま実データ(実際の案件行)に対して実行→結果read-backまで完結できた。

**How to apply:**
- 新しいメニュー関数を書くときは最初から `menuFunction()`(UI薄層) / `coreFunction(explicitArgs)`(処理本体・戻り値を返す) の2関数構成にする。後から分離し直すのは二度手間。
- 処理本体はプロジェクトの`Setup.gs`の`_COMMANDS_()`ホワイトリストに追加する(既存の[[feedback_gas_command_queue]]パターンと合流)。
- 読み取り専用の「対象行を探す」「現在値を読む」ヘルパー(例: `findFirstTestableRowSnapshot`, `readProjectRowSnapshot`)も一緒に足しておくと、find→act→read-backの3手でDrive command queue経由の自動テストが完結する。
- テスト用に置いた`cmd_*.json`/`result_*.txt`は[[feedback_no_drive_file_deletion]]の例外①(コマンドキューのシステムファイル)に該当するので、trash_fileで消してよい。
- 1分トリガーの実処理タイミングは体感より大きくブレることがある(このセッションでは90秒のはずが約8時間かかった=セッション中断が原因)。find→actの間隔が空くと対象データが他の自動処理で変わっている可能性があるので、find直後にすぐactする・結果が想定と違ったら「データが実際に変わった」可能性を先に疑う。

関連: [[project_ankenlist_gas_command_queue]] [[feedback_gas_command_queue]] [[feedback_execute_verify_before_done]] [[feedback_prove_necessity_before_asking_user]]
