---
name: project-ankenlist-duplicate-rows-2026-08
description: "案件一覧マスターの重複行・#REF!焼き付きの原因究明と修正(2026-08-16)。真因はMakeZissiSSの無ガード行追加と全面書き戻し"
metadata: 
  node_type: memory
  type: project
  originSessionId: 73b644d1-509d-4528-a327-6b09095f239f
  modified: 2026-08-17T01:08:40.499Z
---

案件一覧マスター [14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY](https://docs.google.com/a/orgiast.jp/spreadsheets/d/14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY/edit?gid=849096576) の「26-29行に同じ見積URLがある。kimアカウントの編集履歴だが自分ではやっていない＝Claudeか?」という調査依頼から始まった件（2026-08-16）。**Claude Code は原因ではなかった。**

## 真因は2つ

1. **重複行**: 見積書バインドGAS (`orgiast-bound-scripts/zissi/コード.js` の `MakeZissiSS()`) が
   「実施計画書の作成」実行のたびに**重複チェックなしで** 案件一覧の2行目に `insertRowsBefore(2,1)` で1行追加する。
   ミノラス案件は 2026-07-21 に seisaku-team@orgiast.jp が4回、kim が1回実行 → 5行できた（Driveのファイル作成時刻で確定）。
   全体で重複43グループ・139行。**重複行の見分け方: 同一見積URL(E)で F列(範囲)が入っている行が複数**
   （正規の分割請求は F を `管理画面(正式)!A2:AE13` のように広げて展開する方式で、F は先頭行だけ）。
2. **エラーと編集履歴**: `periodExecProjectList → exportToProjectList` の全面書き戻し。
   詳細と一般則は [[feedback-sheet-full-writeback-destroys-formulas]]。
   **kim名義の「置き換えました」履歴は、kimがGASエディタから実行した全面書き戻しの痕跡で、値は変わっていない。**

## 打った手（2026-08-16）

- `w-col-gas`(案件一覧マスターbound) に **`Maintenance.gs`** を追加。コマンドキューのホワイトリストに
  `reportTriggers` / `reportDuplicateGroups` / `repairFrozenErrorCells` / `deleteRowsByList` /
  `ensureDuplicateAlertTrigger` / `setProgress` を登録（CMD_FOLDER_ID `1BkYRq6Ay-Ez6q15UF1t-wg7qcCtEAaKi`）。
- `exportToProjectList` にエラーリテラル除去・スピル領域確保・末尾余剰行削除(上限50)を追加。
- 見積書テンプレ (scriptId `14rDBGxVmN6V3KKpzI8JiLoQNPpdRITp4OTa-asro49mZ6iN4wbonFBvW`) の `MakeZissiSS()` 冒頭に
  二重作成ガード（既存行を提示してYES/NO）を追加。
  **注意: 見積書は各コピーが自前のバインドスクリプトを持つので、このガードが効くのは今後テンプレから作る見積書だけ。**
  既存の見積書からは今も重複行が増えうる → 受け側の日次アラートがバックストップ。
- バックアップ: `Downloads/CLAUDE.md配布/backups/ankenlist-master-20260816.json`（全18シートの値+数式、削除前）。

## 決着（2026-08-17）

**重複ゼロまで完了。1470行 → 1374行（計96行削除）、焼き付きエラー236セル → 実質0（残1件は正常な#N/A）。**
- 76行: 完全クローン + 無傷の重複（機械判定）
- 8行: kim判断（同一実施計画書の重複3件 / 無関係な実施計画書を指す5件）
- 12行: **kim確定ルール「見積書の『解説』シート C37 のURLが実施計画書の正本」**で判定。
  12グループ全てで C37 一致行がちょうど1行あり判定不能ゼロ。残存行の実施計画書がC37と一致することを read-back で12/12検証済み。
  ※このルールは今後の重複判定にそのまま使える。GASコマンド `reportZissiSource(offset,limit)` が自動照合する。

**民泊ファイル誤参照 (2026-08-18 決着)**: `1iDDjNlA6hvAGz4H-2Yk47yax4q-VOvCAgAo3Wy8k9tA`（実施計画書（260930NFD_NextFoward様_民泊業務））が
**11行から誤参照**されていた。5行は重複として削除、4行は `fixZissiUrlFromC37` で C37 の正しいURLに修正(read-back 4/4 OK)。残る2行は正当な理由で残置:
- **row22**: 顧客名が「株式会社NextFoward」でE列(見積書)が空 ＝ **この行こそが民泊案件の正しい持ち主**。触ってはいけない。
- **row147 (株式会社ノイフルス 270217NOI)**: **見積書側の `解説!C37` 自体が民泊URLになっている**＝正本が壊れているのでC37ルールでは直せない。見積書を直すのが先。kim判断待ち。

## 分かった運用上の事実

- **kimアカウントのトリガーは `processCommandQueue` 1件だけ**。`alertDuplicateMitsumori`(重複見積アラート) も
  `alert_BB`(請求カウント不一致アラート) もkim名義では動いていない＝43グループが誰にも気付かれず溜まった。
  ※`getProjectTriggers()` は実行ユーザーのトリガーしか見えないので、他メンバー名義で動いている可能性は残る。
- **行削除が極端に遅い**（1行あたり数十秒）。`indirect`/`importrange` だらけで毎回全再計算が走るため。
  1行ずつ `deleteRow` ではなく**連続行を `deleteRows(start,count)` でまとめる**こと。
- 他シートから 案件一覧 への行番号固定参照は KPI の `=counta('案件一覧'!Z1338:Z)` 1件のみ（行削除で自動追従）。
  aujust-sales-automation は `sheet_row_id` を持つが突合は自然キーなので行ズレ耐性あり。

関連: [[project-ankenlist-gas-command-queue]] [[project-aujust-sales-automation]] [[feedback-execute-verify-before-done]]

## 索引の要約
- [[project_ankenlist_gas_command_queue]]
