---
name: project-booth-new-case-register
description: ブース制作アプリ 新規案件登録(master taskシートへの手入力を廃止)。フォーム1枚→3列ブロック/案件一覧/Driveフォルダ/実行パネルを自動生成。2026-08-31 本番検証済み
metadata: 
  node_type: memory
  type: project
  originSessionId: 68a23010-bd2c-4ca5-beee-93aca303b3a5
  modified: 2026-08-31T12:55:39.253Z
---

# ブース制作アプリ 新規案件登録（task シート手入力の廃止）2026-08-31

kim 指示:「新規案件の登録方法を Task シートに入れなくてもいいようにしてほしい」。kim の選択で **task シートの3列ブロックはアプリが自動生成する**（現場の進捗管理と毎日の同期をそのまま生かすため）／**入口は master の実行パネル側**。

**Why**: これまで新規案件は人が master `task` に3列ブロックを手コピペするのが唯一の登録導線で、列ズレ・登録漏れの温床だった。

**How to apply**:
- 入口: master メニュー「ブース制作アプリ → ➕ 新規案件を登録」→ シート **`➕新規案件登録`**（🚀実行パネルの直後、gid 146618212）。B4〜B15 に入力して **A17 のチェック**で登録。結果は 18 行目（D=リンク / E=日時 / F=状態）
- 実体は booth `NewCase_register(payload, opts)`（`src/NewCaseRegister.js`）。master bound は onEdit で `_ジョブキュー` に積むだけ（`noCase:true` 必須。案件がまだ無いので案件解決を挟むと落ちる）
- フォームシートを作るのは **booth の `NewCaseForm_build()`**。bound 側に置くと「kim がメニューを1回押すまでシートが存在しない」＝手作業になるので booth に一本化した。行番号は bound の `_NewCaseForm_readPayload()` が `getRange(4,2,12,1)` で読む前提＝**動かしてはいけない**
- 後片付け: `_admin_removeTestCase(caseId, {dryRun:true})` → `{dryRun:false}`。クライアント名が `__TEST__` 始まりの案件しか消せない。ブロック削除は `NewCase_removeBlock(blockStart, expectClientName)`（**最終ブロックのみ**。中間を消すと右側全案件が3列ずれる）

**task シートの実測仕様（2026-08-31、`_debug_taskBlockShape(col)` で実測）**:
- 27ブロック / 先頭列 13(M) から3列刻み / 1ブロック=[担当者名, 日付, 進捗] / lastCol 93(CO) / frozen 9行12列
- 行1=クライアント 2=展示会名 3=[地域, 会場] 4=設営日 5=開催日程 6=[実施計画書URL, 見積URL] **素の文字列**(HYPERLINK 式ではない) 7=展示会HP 8=[制作P, 制作D] 9=次MTG(IMPORTRANGE) 10=前回済 11=[残,済,不要] 12=見出し 13〜231=実タスク
- 新ブロックは **既存ブロックを `copyTo(PASTE_NORMAL)` で行1〜234ごと複製**するのが正。行11の countif は相対参照なので自分の列に自動追従し、進捗プルダウン(VALUE_IN_RANGE)と条件付き書式も一緒に来る。**自前で式を書き直さない**
- 行9 の `IMPORTRANGE` は**コピー元の実施計画書 URL を指したまま**になるので、新 URL に差し替えるか**必ずクリア**する
- 列幅は copyTo で複製されないので `setColumnWidth` で別途コピー

**本番検証（2026-08-31、実機で登録→検証→完全撤去まで実施）**:
- `NewCase_register` → C0041 / ブロック94(CP) / 案件一覧41行 / 専用パネル / Drive フォルダ が生成され、行1〜8・行11式・行12見出し・空のタスク欄まで read-back で確認
- `_admin_removeTestCase('C0041')` → ブロック・パネルシート・案件行・Driveフォルダ(ゴミ箱)を撤去、`remnants: []`、master は 27ブロック/lastCol 93 に完全復帰
- **落とし穴**: 行4(設営日)は日付書式付きセルなので `setValue('2026/12/01')` が **Sheets 側で Date に変換される**。read-back を `String()` 比較すると必ず「不一致」になる（値は正しい）。`_NewCase_sameCell()` で日付を正規化して比較するよう修正済み。**日付書式セルへの書き込み検証は文字列比較してはいけない**

**冪等性**: 同じ「クライアント名 / イベント名先40文字」ラベルのブロックがあれば新規作成せず再利用。案件一覧側は (masterSsId, masterCol) で重複判定するので、翌朝3時の `BulkImportFromTaskMgmt_run` が二重に作ることはない。

**ラベル規則は3か所で一致必須**: `_NewCase_normalizeLabel` = `_Panel_eventMap`（`\s+`→空白1つ・trim・イベント名 `slice(0,40)`）、`caseName` = `BulkImportFromTaskMgmt`（`eventName + ' / ' + 地域`）。ずれると同期が同じ案件を二重作成し、パネルが `イベント特定失敗` で落ちる。

関連: [[project-booth-production-app]] / [[project-booth-exec-panel-percase]]
