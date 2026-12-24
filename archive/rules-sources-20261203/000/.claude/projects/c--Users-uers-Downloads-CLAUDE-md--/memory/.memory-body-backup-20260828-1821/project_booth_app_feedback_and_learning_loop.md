---
name: project_booth_app_feedback_and_learning_loop
description: ブース制作アプリ(GAS)の不具合報告フォーム・搬入出計画AF1改修・完成物学習ループ設計(2026-08)
metadata: 
  node_type: memory
  type: project
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
  modified: 2026-08-16T05:04:58.471Z
---

ブース制作アプリ = `Downloads/ブース制作アプリ`(clasp, scriptId 1aYHQBP…、案件一覧Sheet 1mEa2mL…にバインド)。master=タスク進捗管理表 1t6eMvbPIu…（「🚀実行パネル」シート）と統合。実行パネルは「▶チェック→master simple onEdit が状態書込→booth `processCommandQueue`(1分トリガ)がホワイトリスト `_cmdQueue_commands()` 経由で実行」方式。Driveコマンドキュー folder=1W9uuMTPO…（cmd_*.json→result_*.txt）。

## 1) 不具合・要望フォーム（2026-08-10 実装・稼働）
- 実行パネルに「🐛 不具合・要望を報告」▶（feature, noCase, command=Feedback_submitFromPanel）＋下部に🐛入力欄(種別/タイトル/内容/送信結果, Panel_rebuildが描画, feedbackRow=33)。
- `Feedback.js`: パネルの入力欄を col A タイトル(_FEEDBACK_TITLE_PREFIX '🐛 不具合・要望の入力欄')で探し、master「不具合要望」シートへ append(日時/種別/タイトル/内容/状態=new/対応メモ)＋Script Property `DISCORD_FEEDBACK_WEBHOOK` があればDiscord通知(best-effort)。開発側はこのシートを読んで対応→状態done。
- 反映は clasp push -f → cmd(Panel_rebuild) 投入で実行。

## 1-b) 画面キャプチャ添付（2026-08-21 kim 要望・実装/検証済み）
- **正式ルート = master メニュー「ブース制作アプリ」→「🐛 不具合・要望を報告 (画像OK)」**（bound script `1Mahw6Mul…` / `Feedback.js` + `FeedbackDialog.html`、Ctrl+V/ドラッグ/ファイル選択・5枚/各10MB/合計25MB）。Drive「不具合要望スクショ」(master の親フォルダ直下)へ保存 → master「不具合要望」シートに追記 → cmd キューで booth `Feedback_notifyExternal` が Discord へ **multipart 実添付**（flags:4）。
- シート列を拡張: `G=画像`(URL改行区切り) / `H=送信元`（`パネル` or `ダイアログ(<シート名>)`）。既存6列シートは自動マイグレーション。
- **シートに Ctrl+V した画像は送れない**（GAS 制限）→ [[feedback_gas_sheet_pasted_image_unreadable]]。パネル経路は `unreadable` 枚数を数えて案内し、画像は消さない。
- `Feedback_submitFromPanel(panelName)` は panelName 省略時 JobQueue 文脈依存＝直接実行するとインデックスパネルを読む。検証は必ずパネル名を渡す。
- **「不具合要望」シートは 2026-08-21 まで存在しなかった** = 2026-08-10 の実装以降の報告は記録されていない可能性が高い（今回の検証で作成）。
- **Discord 通知は Script Property `DISCORD_FEEDBACK_WEBHOOK` が未設定**で `skipped:'no webhook'`。通知したい channel が決まり次第 webhook を設定する（未設定でもシート記録は動く）。
- **入力欄はシートに二重に持たない (kim 2026-08-21 決定)**: パネルの🐛入力欄(種別/タイトル/内容/送信結果)は撤去し、機能表の🐛行は `📋 メニューから` の案内行(チェックボックス無し・📤資料アップと同形式)にした。画像を送れるダイアログが上位互換で、欄が二つあると「どっちで送るのか」が現場で分かれるため。`Feedback_submitFromPanel` は再構築前の旧パネル互換で残置。
- **メニューはパネルと重複させない (kim 2026-08-21 決定)**: master メニューから「この案件で○○生成」18件＋master同期2件ほか計22項目を削除。残すのは8項目=パネルを開く/この案件のパネル/再設置(修復)/使い方シート/案件一覧/Claude生成物シート/預かり素材PDFアップロード/🐛不具合報告(画像OK)。判断基準は「パネルの▶で実行できるものはメニューに置かない・パネルでは実現できないもの(画面を開く・ファイル選択ダイアログ・修復)だけ残す」。関数本体(`gen*ForActive` 等)は残置＝1行で復活可能。
- 検証コマンド: `_test_feedbackPanelImage(panelName)` / `_debug_feedbackPanelImages(panelName)` / `_admin_clearPanelImages(panelName)`。

## 1-c) ダイアログ「送信に失敗しました」の真因と修復（2026-08-27）
kim 報告のエラー。**行は記録されていた**（master「不具合要望」row3 = 2026-08-27 13:28 の要望）。真因は戻り値に Date が混ざり `google.script.run` が運べなかったこと → [[feedback_gas_script_run_cannot_return_date]]。
- 修復（master bound `Feedback.js` / `FeedbackDialog.html`、実装 Codex / spec+verify 監督）: 戻り値を全部文字列化 / 関数全体を try-catch して `{ok:false,error}` / `I列=受付ID` で submitId dedup / `copyFormatToRange` の幅不一致(6列→2列)修正 / `Feedback_getContext` は書き込みしない（開くだけで migration しない）/ フロントは falsy 時に「記録シートを確認して。重複送信しないで」＋リンク。
- 回帰テストは `test/frontend-feedback.test.js` [Test 5-7]。**修正前のコードで落ちることを確認済み**（`result.readBack.0 is transportable` が ✗）。
- 診断は booth の読み取り専用 `_debug_feedbackLog(limit)`（末尾N行＋A列が Date かを返す。CommandQueue whitelist 登録済み）。
- **Layer2(実ブラウザでの送信)は未実施**: GAS のモーダルダイアログはログイン済みブラウザからしか開けず、この PC の自動化用 Chrome プロファイル(meditation-broadcaster/profile-dry, CDP 9223/9224)は**すべて未ログイン**。kim の1クリック待ち。
- 付随所見: master SS は**未ログインのブラウザでも開けた**（リンク共有が広い）。要確認。

## 2) 搬入出計画の改修（2026-08 実装, push済・要実データverify）
- 総容積を **zissi「アイテムリスト」シート AF1(合計セル)** から取得(kim指示)。`Phase2_VolumeCalc.js` に `_Phase2_readItemListAF1(zissi)` 追加、estimateTrucks が AF1数値>0なら totalVolume に採用(無ければ従来の備品マスタAP列合算にフォールバック)、返り値に volumeSource 追加。
- 詳細出力を **zissi「搬入出計画」シート 21行目以降(A列)** へ書き出し。`Phase2_OperationsPlan.js` の logistics 分岐、Doc作成直前に bodyLines を 搬入出計画!A21〜へ setValues(シート無ければskip、Doc出力は従来通り併存)。
- 検証: 実データで estimateTrucks の volumeSource='アイテムリスト!AF1' と 搬入出計画21行目書込を確認する(AF1が埋まった案件で)。

## 3) 完成物学習ループ（設計確定・未実装、Codex委譲予定）
kim要望: 各タスクで「AI出力」と「実際の完成物」を比較し、次回同じ物を作れるようロジック(プロンプト/テンプレ)を改善する流れ。
- **完成物の在処(kim回答)**: 案件プロジェクトフォルダ ＋ メール添付 ＋ LINE(LINEは営業自動化アプリ aujust が紐付け取込済なのでそこから取得)。
- **対象タスク(kim回答, 優先)**: 搬入出計画・アイテムリスト・制作物一覧・施工手順書・パース制作・図面制作。
- **手動アップロード要望**: 実行パネルに「実際に完成したものを登録」欄(案件×タスク種別でファイル/URL登録→案件フォルダ「完成物」サブ＋参照シート)。※既存の「📤 資料をアップ(預かり素材)」導線(00預かり素材folder+taskシート📎行)を流用/拡張できる。
- **設計**: 完成物リポジトリ(案件×タスク種別) → Claudeで「AI出力 vs 完成物」差分分析 → 次回生成用の修正指示(プロンプト差分)を改善ノートに蓄積 → 各Phase生成のsystem promptに反映。定期自動ピックアップは「候補提示→人が確認して確定」(誤取込防止、全自動確定にしない)。
- 実装方針: §1.18に従い Codex(WSL)へ委譲、監督(Opus)は spec/review/clasp push/verify。パイロット=搬入出計画から。

関連: [[project_booth_production_app]] [[project_booth_master_integration]] [[feedback_gas_command_queue]] [[feedback_codex_windows_sandbox_bug_use_wsl]]

## 1-d) 「不具合要望」の自動取り込み（2026-08-28 実装・実データ検証済み）
kim 質問「ここに要望溜まっていくけれど自動で拾って実行してくれるのか」→ **拾っていなかった**（書き込むだけで、読むジョブが1本も無かった）。
- **GAS**: `src/FeedbackApi.js`。既存 WebApp(`CaseApi.js` の `doGet`、deploymentId `AKfycbw029LMCGep8CBGDRg1EOb_gsI81zeGqCmq8umPsRQkwYP1MSae7pSDkLJ6vBpKNq87`)に
  `action=feedback`(未対応行の JSON) と `doPost` の `resolveFeedback`(状態=done + 対応メモ追記)を追加。token は既存の `CASE_API_TOKEN`。
  **push だけでは反映されない**（配信は version 固定）。`clasp deploy -P <dir> -i <deploymentId> -d "…"` で再デプロイが必須。
- **ローカル**: `orgiast-claude-rules/tools/booth-feedback-intake.mjs`。未対応行を取得 → `~/.claude/next-session.md` の「## 残TODO」に追記。
  台帳 `~/.claude/booth-feedback-ledger.json` ＋ 本文の `[FB:<key>]` 突合で二重に冪等。設定は `~/.claude/booth-feedback.env`。
  `--list` / `--dry-run` / `--resolve <key> --note "…"`（done 書き戻し）。API 失敗時は **next-session.md を書かず exit 0**。
- **タスク**: `OrgiastBoothFeedbackIntake` 毎日 03:00（`register-booth-feedback-task.ps1`、wscript+run-hidden.vbs で窓なし）。03:20 の OrgiastAutoSession が同じ晩に拾える順序。
- **安全ゲート（意図的）**: 積む TODO に必ず `着手可否は kim 判断待ち` を入れる。`auto-session.mjs` の `todoExclusionReason()` が「判断待ち」を除外するので、
  **社員の自由記述が無人セッションで本番コードを書き換えることはない**。kim の GO が出て初めて実装が走る。回帰テストで固定済み。
- key は受付ID(I列)、無い旧行は `row<行番号>-<yyyyMMddHHmm>`。
- 実測: open 3 → row3(見積書→原価/請求/粗利)を done 化、row2 は「案件単位は稼働・全案件横断は未実装」と対応メモを付けて new のまま、残 2 件を残TODO #16/#17 に注入。2回目実行で増えないことも確認。
- **Codex のテストは WSL 前提の POSIX パス決め打ちで Windows だと4件落ちた**（`path.join` に直して 10/10 green）→ [[feedback_test_under_real_runtime_conditions]]
- **未解決(別件・私の変更が原因ではないことを A/B 実測で確認済み)**: 案件情報 API(`action` 無し=施工手順書ジェネレーター用)が
  実在するクライアント名(例 `株式会社トラストスタジオ`/C0001)でも `case not found` を返す。**version 3 を一時デプロイして同じ結果**＝以前から壊れている。
  疑いは WebApp 実行時の `SpreadsheetApp.getActive()`（bound script でも web app 文脈では案件一覧を取れていない可能性）。要別セッション。
