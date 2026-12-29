# Sheets 追記の列位置と同時書き込み

2026-12-03: `values.append` の範囲は書込座標ではなく、論理テーブルを検索する範囲である。`A:AN` と `RAW` / `INSERT_ROWS` を指定しても、末尾に AN 列から始まる表があると `AN5:CA5` に40列を書き込む（scratch 実測）。

共通 `createSheetsClient().append()` は次の順序に統一した。

1. A列開始・非空行・指定幅以内を検査する。
2. タブ単位で固定IDの developerMetadata を作り、同じIDの重複作成が拒否されることを利用して複数PC間の追記を排他する。競合は最大6回まで取得を試し、他の所有者のロックを期限で奪わない。
3. 排他中にタブ全体を読み、右側の離れたデータを含む最終行を求める。次行の A列 (`columnIndex: 0`) へ `updateCells` で書き、同じbatch内で自分のロックだけを解除する。必要なグリッド拡張は末尾だけに行い、既存行の挿入・移動はしない。
4. タブ全体を読み戻し、追加対象の全値と一致する連続行を特定する。末尾N行とは仮定しない。特定できない・複数ある場合は例外とし、自動再追記しない。
5. 読み戻しで特定した A列開始の `updatedRange` を返す。

明示行への update だけでは、同時に同じ次行を取得した2台が上書きし得る。`appendCells` 単独も scratch の同時実行で片方の行が残らないケースがあったため採用しない。行挿入＋書込みの単一batchは追記同士には合格したが、既存の状態更新が保持する行番号を動かすため採用しない。metadataの排他と明示座標書込なら行番号が変わらない。通信エラー時は書込POSTを再試行しない。既存の followup-ledger の pendingSync・IDによる再照合を維持する。

影響経路: followup-ledger の新規保存・sync・history、同じクライアントを使う deadline-ledger / expense-leak-check / origuchi-referral-monthly。診断用の空 `values.append` は実データを持たず対象外。

検証: 共通クライアントの回帰テスト、followup-ledger と利用側テスト。scratch は通常・右側表・疎な行・空行、3クライアント同時実行を3回。既存行の全値不変、新規行の全値一致、重複なしを確認。metadata同時作成は200/400各1件となり、自分のmetadataだけを解除できることも実測。

留意点: 全タブを前後2回読み、排他用APIも使う。取得直後のプロセスクラッシュや曖昧な書込応答ではロックが残る場合がある。自動期限解除はせず、所有処理の終了と書込実物を照合してから復旧する（曖昧時に書き続けない）。並行する古いクライアントはこの排他に従わないため、配布完了前を安全とは扱わない。本PRは未マージ・未配布。既存の重複・断片レコード統合はこの変更では行わない。

公式仕様: [values.append](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append)、[batchUpdate](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate)（ともにログイン不要）。
