---
name: project-ankenlist-lost-rows-2026-09
description: 案件一覧マスターで新規見積の行が消える不具合の真因と修正(2026-09-18)。全面書き戻しと外部からの行挿入の競合。取りこぼし判定の落とし穴つき
metadata: 
  node_type: memory
  type: project
  originSessionId: 1fd22665-98e7-4e80-803a-ed8423297fd0
  modified: 2026-09-18T05:09:11.373Z
---

大平沙織さんから「案件一覧マスターに新規作成の見積書が入力されなくなっている」(2026-09-18 13:01)。
案件一覧マスター [14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY](https://docs.google.com/a/orgiast.jp/spreadsheets/d/14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY/edit?gid=849096576)。

## 真因: 全面書き戻しと外部からの行挿入の競合

`w-col-gas` の `periodExecProjectList` は **開始時に `getDataRange().getValues()` のスナップショットを取り、
最大30分処理して、最後に `exportToProjectList` で2行目から全面 `setValues`** する。
その間に見積書側 (`zissi/stock` の `AddtoYosanUrl`) が `insertRowsBefore(2,1)` で新規案件を挿入すると、
**古いスナップショットの書き戻しで新規行が上書きされて消える**。

**2026-08-16 に自分が足した「末尾余剰行の削除(上限50)」が事態を悪化させた。**
それ以前は挿入で1行ズレて末尾に余剰行が残っていた(＝痕跡があった)が、
この削除でその行まで消えるようになり **痕跡なく消失** するようになった。恒常故障ではなく
**定期実行と重なったタイミングの見積だけが消える間欠障害**なので気付きにくい。

一般則は [[feedback-sheet-full-writeback-destroys-formulas]] と同根:
**長時間処理の先頭で取ったスナップショットを最後に全面書き戻す設計は、その間の外部書き込みを必ず消す。**

## 打った手 (2026-09-18)

- `exportToProjectList(sheet, listData, guard)`: 書き戻し直前に行数とE列キーを再取得し、
  スナップショットと食い違えば **`setValues` も末尾行削除も一切せず `"aborted_conflict"` で中止**。
- `periodExecProjectList`: **中止時は進捗(`shtProgress` A2)を保存しない**。
  進めるとその回の更新が次回の対象から外れて取りこぼす。Codex 実装版はここを進めていたので自分で直した。
- `zissi` / `stock` 両方: `MakeZissiSS_AddtoYosanUrl` で `MakeZissiSS()` を `try/finally` で囲い、
  実施計画書の作成が落ちても `AddtoYosanUrl()` は必ず走るようにした。
  `AddtoYosanUrl` に read-back + 1回リトライ + 失敗時 `Browser.msgBox`(黙って成功 toast を出さない)。
- 8/16 の二重作成ガードが案件一覧の全行 `getValues()`(1300行超・数分)をしていたのを `createTextFinder` に置換。
- `Maintenance.gs` に読み取り専用の `reportMissingMitumoriRows(sinceIso)` /
  `reportRowsByClient(keyword, colLetter)` と、復元用 `restoreAnkenRowFromMitumori(url, dryRun)` を追加。
  ホワイトリストは `Setup.gs` の `_COMMANDS_()`。CMD_FOLDER_ID `1BkYRq6Ay-Ez6q15UF1t-wg7qcCtEAaKi`。
- push 前に別ディレクトリへ `clasp pull` してリモート現状を全ファイル比較し、他者の直接編集が無いことを確認。
  バックアップ: `Downloads/CLAUDE.md配布/backups/w-col-gas-remote-20260918/`。

復元した3件(いずれも read-back OK): ネクサスエージェント様(270304NXA サルコーマ学会) /
タカコ様(261001TAK 昼食会) / ニッケ機械製作所様(261101NIS 設立50周年)。

## 取りこぼし判定の落とし穴(重要・次回もここで間違える)

「Drive に見積書があるのに案件一覧のE列に無い」だけでは**消失と断定できない**。今回25件中22件が偽陽性だった。

1. **毎日自動生成される `御見積書 テンプレート…_temp`**(見積ストック)が大量に引っかかる。19件。載らないのが正常。
2. **実施計画書が未作成**なだけ。案件一覧の行は「実施計画書の作成」を押して初めて生まれる。
   判定は見積書の **`解説!C37`**(実施計画書URLの正本)を見る。
3. **C37 がテンプレ原本を指す誤参照**。山畑コンテナ製作所様の C37 は
   `1gtViI90jp32cnd93x-_x0USBVq6Ym72ZQyeUha6vIgI`(＝実施計画書テンプレ ver2・2014年作成)だった。
   **C37 にURLがあるだけでは足りず、参照先のファイル名が
   `実施計画書（<コード>_<クライアント名>様 _<案件名>）` 形式で顧客名が一致するかまで確認する。**
   同種の誤参照は 2026-08 の民泊ファイル誤参照([[project-ankenlist-duplicate-rows-2026-08]])と同じ型。
4. **作業用の複製ファイル**(「…のコピー」)。元の見積書が既に案件一覧にあるので、追加すると重複行になる。
   メディアネットワーク様がこれで、行81/82 に前金/残金として既登録だった。

→ 復元前には **E列(見積書URL)とD列(実施計画書URL)の両方**で照合すること。
`restoreAnkenRowFromMitumori` はこの二重照合を内蔵し、どちらかに在れば skip する。`dryRun` で中身を見てから実行する。

関連: [[project-ankenlist-duplicate-rows-2026-08]] [[project-ankenlist-gas-command-queue]] [[feedback-execute-verify-before-done]]
