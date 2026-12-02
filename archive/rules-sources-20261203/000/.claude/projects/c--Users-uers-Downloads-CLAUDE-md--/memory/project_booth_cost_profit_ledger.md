---
name: project_booth_cost_profit_ledger
description: ブース制作アプリの原価・請求・粗利台帳 (Phase_CostProfit_generate)。2026-08-27 実装・C0039で本番検証
metadata: 
  node_type: memory
  type: project
  originSessionId: 56e2a87f-d3aa-4bd3-b704-7c51029e6239
  modified: 2026-09-02T18:39:54.916Z
---

kim 要望（master「不具合要望」row2/row3、2026-08-21/08-27）= 「メールで届いた見積を原価に入れ、制作物価格表の該当シートを参照して請求金額と粗利を出す」「原価を集めるシートを作って追記していく」。実装 Codex / 仕様・レビュー・本番検証は監督。触る前にこれを読む。

## 導線と置き場所
- 実行パネル `💰 原価・請求・粗利を出す` = booth `Phase_CostProfit_generate(caseId)`（CommandQueue whitelist 済み）。
- **`見積書を作る` の最後でコマンドキューへ投函**（インライン実行だと見積生成と合算で6分制限に届く。単独実行の実測 226〜362秒）。
- 台帳は **zissi の `Claude_原価粗利`**。見積ファイルは毎回タイムスタンプ付きで新規作成されるので台帳を置いてはいけない。
- 判定シート **`Claude_原価粗利_ファイル`**（ファイル名/判定ドロップダウン/根拠/最終取込日時）。

## 設計上の確定事項（実測で決まったもの）
- **区分4種**: `原価`(合計に入る) / `原価(候補)`(選択肢・入らない) / `請求`(自社見積=売上) / `入金`(自社発行の請求書・前金＝請求の内訳なので入らない)。置換された旧行は `原価(旧)` 等にして**残す**（削除しない・L列の手入力メモは触らない）。
- **再実行は「同じ出典の行を(旧)に落として書き直す」**。キー一致マージにしていたら Claude の項目名の揺れで **原価 920,200 → 1,530,200 に膨張**した（同じ費目が別名で追記された）。
- **xlsx/xls/Google Sheets の見積は添付でなくテキスト抽出**（Drive REST copy で Sheets 変換→値読み→一時ファイル trash）。`CaseMaterials_kindForMimeType` が空を返す形式は添付枠を食わせない。これで請求側 1行→8行（本体は `イルミネーションお見積り.xlsx` だった）。
- **ファイルの原価側/請求側を LLM に毎回判断させない**。同じ入力で3回目に `costTotal 0 / billTotal 0`（全部を「候補」と判定）になった。→ 判定シートを正とし、人が直した判定は二度と上書きしない。`自動` のものだけ LLM が振り分ける。
- 価格表は既存の `_Estimate_loadPriceList()` を再利用し **12,000字で切る**（切らないと cache_creation 80k tok・実行362秒）。
- kim が貼った旧URL `key=0AoU7jwDkjHb_...#gid=8` は **既存の `ESTIMATE_PRICE_LIST_ID`(18Z6KHgEKNq1...) と同一ファイル**「制作物価格表テンプレート」。`gid=8` は旧形式の位置指定で現存しない（sheetId=7 が「計算用」）。**特定シートを決め打ちしない**。
- Growi マニュアルフォルダ `1LMRI2jFpVG3WnDYlepgbOuyJ6ZBYzI8B` は既に `MANUAL_PARTS_FOLDER_ID` として実装済み＝新規実装不要。

## C0039（医療法人阡周会様 / 病院の外壁イルミネーション装飾・施工依頼）の実測
最終実行: 原価 1,291,760 / 請求 731,400 / 入金 318,000 / 原価(候補) 39,875 / 粗利 -560,360。
- 原価が高いのは **御見積書A と B の両方を計上**しているため（同じ工事の改訂版なら二重）。コードでは判別できないので**負けた方を判定シートで `除外`** にする運用。xlsx 2件は `自動` のまま＝kim が `請求`/`除外` を選べば固定される。
- 粗利がマイナスに見えるのはこの判定が未確定なだけ。**確定作業は判定シートのドロップダウン1回**。

## 出所表示（2026-08-28 kim 指示で追加・実測verify済み）
`Claude_原価粗利_ファイル` を11列に拡張（差出人/メールアドレス/送信元ドメイン/件名/受信日時/ファイルを開く/メールを開く）＋列幅設定（A=420）。台帳は M列に `ファイルを開く`。**J列(出典)は素のテキストのまま**（マージキーが J を使うので数式化すると冪等性が壊れる）。
- 出所は案件一覧SSの `Claude_メール添付取込` と**保存名で join**。ファイルURL=driveFileId、メールURL=`_MailAttach_gmailUrl(messageId)`。
- **差出人は `<mail@…>` を含まない表示名だけが普通**（実データ `アミューズ 吉川` / `河野洋之　（医）阡周会`）。`<>` 前提のパースで名前を全部落として全行空になった。**aujust API の `sender` は現在 null**を返すのでログ列だけが情報源＝メールアドレス/ドメイン列は空のまま（埋めたければ aujust 側の取込を直す必要がある・別スコープ）。
- 受信日時は UTC ISO で保存されているので JST 表示に整形して出す。

## 残り
- 判定シートの初期値を kim が一度直す（御見積書B / xlsx 2件）。
- (旧)行が溜まるので、行数が増えたら別シートへ退避する仕組みは未実装。

## 全案件横断の集約（CostRollup、2026-09-03 master マージ・本番配布）
row2 の「パートナー/仕入先/手配先の原価を横断で集めるシート」は `src/CostRollup.js`
（`CostRollup_rebuild()`）として実装済み。各案件の `Claude_原価粗利` から `原価`系の行だけを集め、
`💰原価台帳(全案件)` シートへ仕入先→項目→更新日時の順で書き出す（案件一覧 SS 直下に作成）。
実行パネルに `💰 仕入先ごとの原価を全案件で集計する`（command=`CostRollup_rebuild`, `noCase: true`）
として登録済み・`CommandQueue` whitelist 済み。コミット `66412e0` で新設、2026-09-03 に
`feat/booth-feedback-6items-20260902` を master へ ff merge・`clasp push -f` で本番 Apps Script へ配布済み
（テスト 225/225 green）。
- **未検証**: 本番でまだ一度も実行されていない（案件一覧 SS を実読みして `原価台帳`/`仕入先` の文字列が
  存在しないことを 2026-09-03 に確認）。`clasp run CostRollup_rebuild` は
  「Unable to run script function...」で失敗する — GCP プロジェクト未紐付けによる既知の OAuth 同意待ち
  制約（[[project_booth_exec_panel_percase]]、JobWatch の `setupOnce` と同じ制約）。
  **次にやること**: kim がパネルの `💰 仕入先ごとの原価を全案件で集計する` を1回クリックするか、
  clasp run 用の OAuth 同意が済んだ後に無人セッションが実行して、シートの実データを確認する。

関連: [[project_booth_production_app]] [[project_booth_app_feedback_and_learning_loop]] [[feedback_gas_script_run_cannot_return_date]] [[feedback_office_formats_need_pdf_conversion]] [[feedback_sheet_full_writeback_destroys_formulas]]

## 索引の要約
- 見積書タスクに連動。区分4種/再実行は(旧)化で冪等/xlsxはテキスト抽出/ファイルの原価側判定は人が固定。触る前に読む
