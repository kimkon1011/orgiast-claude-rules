---
name: project-ankenlist-gas-command-queue
description: 案件一覧マスターGAS(scriptId 1J6uQWdUunPVqtil1u5h6q7lIp4zDHB2C6RYr61fCnop2ZKtqbH0mUKvM)にコマンドキュー導入(2026-08-15)
metadata: 
  node_type: memory
  type: project
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
  modified: 2026-09-08T14:13:16.015Z
---

案件一覧シート(`14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY`)にバインドされたGASプロジェクト「案件一覧マスター」。ローカル`Downloads/CLAUDE.md配布/w-col-gas/`(既存だが放置されていた、git remoteなし)。

**2026-08-15 経緯**: kimが見積ファイルを修正した後、案件一覧への反映(`periodExecProjectList`関数、20分ずつ処理するresumableバッチ)をどう実行するか聞かれた。`clasp run`を試したが**orgiast.jpのWorkspaceポリシーでExecution APIがブロックされている**ことが判明([[feedback-gas-command-queue]]の既知パターンそのもの)。この場でコマンドキューを追加。

**追加したもの**:
- `Setup.gs`: `setupOnce()`(kimが1回▶実行するだけ) → `installCommandQueue()`(Drive folder `claude-w-col-gas-cmds`作成+`CMD_FOLDER_ID`保存+1分トリガー設置、**既存トリガーは一切削除しない**)
- `_COMMANDS_()`ホワイトリスト: `periodExecProjectList`, `resetProgressForTargetRows`(一時ヘルパー、進捗ポインタを手動で巻き戻す用)
- `appsscript.json`に`executionApi: {access: MYSELF}`追加。**oauthScopesはあえて明示宣言していない**(このプロジェクトは既にMailApp等使用中の複数アラート機能があり、明示リスト化すると自動検出が効かなくなり既存機能を壊すリスクがあったため。新規プロジェクトのテンプレとは異なる判断)。

**2026-08-16 setupOnce実行完了**: kimが実行、権限承認画面は出ず即成功(既存スコープで足りていた)。`CMD_FOLDER_ID = 1BkYRq6Ay-Ez6q15UF1t-wg7qcCtEAaKi`(Driveフォルダ`claude-w-col-gas-cmds`)。1分毎のprocessCommandQueueトリガー設置済み。**以後はDrive MCPで`cmd_<id>.json`(body: `{"command":"periodExecProjectList","args":[]}`等)をこのfolderIdへ`create_file`(text/plain, disableConversionToGoogleType)すれば1分以内に拾われる**。periodExecProjectListは最大20分かかるので`result_<id>.txt`が出るまで気長に待つ。
- 2026-08-16 periodExecProjectListをkimがGASエディタから2回実行し、進捗822→1096→1469(完走、シートに書き出し完了)。「株式会社イマジナ」の行で`evalIValuesList`がTypeError(見積ファイル参照が壊れている)を出したが try/catch で継続、致命的ではなかった。
- **2026-08-16 最終確認済み**: ABAL(ヘッダー行混入解消、正しい行番号に復帰)/TerraDrone(870行の「古原有希子」誤記→TerraDrone株式会社に修正)ともシート側で正しく反映確認(`probe-suspect-rows.ts`で実データ確認)。aujust-sales-automation側backfillの再dry-runで「変更予定0件」=もう危険な自動リネーム候補は無い。
- **副産物**: 「要マージ」候補が14→20件に増加(重複customerレコード)。目立つ新規発見: 「株式会社START」は37件のdealsを持つ別レコードとしても存在し(今回リネーム対象の2件レコードとは別)、統合が必要。この重複統合作業自体は未着手・別途kim判断待ち。

**periodExecProjectListの注意点**: 20分/回のresumableバッチ(`定期実行進捗`シートA2に進捗行を保存、data配列index、シート行=index+2)。既存の進捗が対象行より先に進んでいると、その回では対象行に触れない(巻き戻しが必要)。

**2026-09-08 「今すぐ更新」メニュー追加**: kimから「更新頻度が遅いので数字を直したらすぐ反映したい」と要望。onOpen()の「🧰 GAS」メニューに2項目追加:
- `updateSelectedRowsNow`(選択行だけ即時更新、進捗カーソルに触れない) / `updateAllProjectsNow`(periodExecProjectListを今すぐ1回実行、続きから)
- 両方とも`LockService.getDocumentLock()`で排他化(定期実行と同時に走ると互いのsetValuesが上書きし合う問題をCodexレビューで指摘され追加)。`periodExecProjectList`はロック取得失敗時`"skipped_locked"`を返すようになった(戻り値の意味が変わったので、この関数を呼ぶ他コードがあれば戻り値チェックに注意)。
- Codexレビューで重大バグ発見: 主行判定はE列だけでなく**F列も空でないこと**が必要(F列だけ空の行は展開サブ行で、対象にすると`adjustRange`の既定値でI〜AM列を壊す)。実処理は`E列 && F列`両方チェックに統一。
- `CMD_FOLDER_ID = 1BkYRq6Ay-Ez6q15UF1t-wg7qcCtEAaKi`は変わらず有効(2026-08-16と同じ)。

関連: [[project-aujust-sales-automation]](顧客名バックフィルの発端) [[feedback_gas_ui_menu_headless_test_split]]
