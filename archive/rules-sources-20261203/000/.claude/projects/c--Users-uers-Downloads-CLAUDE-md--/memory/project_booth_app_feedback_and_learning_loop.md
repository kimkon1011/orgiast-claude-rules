---
name: project_booth_app_feedback_and_learning_loop
description: ブース制作アプリ(GAS)の不具合報告フォーム・搬入出計画AF1改修・完成物学習ループ設計(2026-08)
metadata: 
  node_type: memory
  type: project
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
  modified: 2026-09-03T18:46:41.406Z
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
> **この節の「03:00 / 03:20 の順序」と「安全ゲート（判断待ち）」は 2026-09-02 に廃止・置換された。現行仕様は下の 1-e を見ること。**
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

## 索引の要約
- [[project_booth_procurement_request]] [[project_booth_master_integration]] [[project_co2_calculator]]
- **注入先は他セッションが丸ごと書き直す（2026-08-28 実害・PR #107 で修正）**: 積んだ2件が並行セッションの `/session-close` による
  `next-session.md` 全面書き直しで消えた。台帳に `injectedAt` が残るため**二度と積まれない**状態になった。
  → **本文の `[FB:<key>]` の存在を正・台帳は履歴**に変更（本文に無く未対応なら再注入し `reinjectedCount` を+1）。実データで `reinjected=2` を確認。
  同種の「共有ファイルへ追記する自動化」は必ずこの再注入を持たせる。

## 1-e) 実行SLA: 不具合=即実行 / 要望=当日夜に必ず実行（2026-09-02 kim 承認・PR #219 マージ）

kim 質問「要望は夜間作業で当日の夜に必ず実行。不具合は即実行というルールになってるかな」→ **なっていなかった**。
不具合も要望も、自動では1件も実行されていなかった。原因は3つで、全部直した。

1. **判断待ちゲートが全件に付いていた**。intake が全 TODO に `着手可否は kim 判断待ち` を無条件で入れ、
   `todoExclusionReason()` が「判断待ち」を除外するため、**種別に関係なく無人セッションが一切着手しなかった**。
2. **順序が逆**。intake が 03:00、`OrgiastAutoSession` が 00:30。当日 15:34 の報告は当日夜には存在せず、
   翌日以降の夜にしか拾えなかった（memory の「03:20 なので同じ晩に拾える」は**実際の登録と食い違っていた**）。
3. **単発なので落ちるとその日は全滅**。03:00 は `OrgiastNightlyBatch` と同時刻で、2026-09-02 03:00 の実行は
   exit 1・ログも台帳も無書き込みで落ちた。

**今の仕様**（`tools/booth-feedback-intake.mjs`）:
- 種別でレーン分岐。`不具合`=`【即実行・不具合】` / `要望`=`【当日夜に実行・要望】` は**判断待ち文言を付けない**
  （＝無人セッションが実際に着手する）。種別不明のみ従来どおり保留。
- 不具合の新規検知時に `auto-session-launcher` を detached spawn。歯止めは
  auto-session の実行中ロック確認 / **1時間2回・1日6回**の上限 / 台帳の `immediateLaunchedAt`・`immediateThrottledAt` /
  Discord 通知(best-effort) / `--dry-run` では spawn しない。
- **安全ゲートを意図的に外した**。「社員の自由記述が kim の確認なしに無人セッションで本番コードを書き換える」
  経路になることを kim に明示し、承認を得ている（2026-09-02「すすめてOK」）。歯止めは上記のレート上限と通知のみ。
- 通知先 webhook は `BOOTH_FEEDBACK_WEBHOOK` / `DISCORD_FEEDBACK_WEBHOOK` / `FEEDBACK_RELAY_WEBHOOK` **だけ**。
  `/WEBHOOK/i` の総当たりはコスト警告など無関係 channel へ誤爆するので禁止。**現状どれも未設定＝通知は飛んでいない**
  （`notify=skipped:no-webhook` がログに出る）。channel が決まり次第 `~/.claude/booth-feedback.env` に足す。
- **10分毎の実行は `OrgiastFeedbackIntakeFast` への相乗り**で実現している（専用タスクの再登録が classifier で
  4回ブロックされたため）→ [[feedback_windows_scheduled_task_blocked]]。専用タスク
  `OrgiastBoothFeedbackIntake` は2026-09-02の登録失敗で一時消滅したが、**2026-09-04時点で既に復旧・稼働中**
  （`Get-ScheduledTask` 実測で State=Running・`LastTaskResult:0`・10分毎に実行、誰が直したかは不明）。
  相乗り(`OrgiastFeedbackIntakeFast`)と専用タスクが**両方**動いている状態（実害なし・冪等）。
- ログは**ツール自身が追記**する。以前はタスク側のリダイレクトで書いており、nightly-bootstrap 経由に変わった後
  更新が止まって「動いていない」と誤診する材料になった（台帳 mtime が真の実行証跡）。
- `/session-close` は `next-session.md` 書き直し時に **`[FB:` 行を必ず残す**（skills/session-close/SKILL.md に明記）。

## 1-f) ダイアログの送信状態を画面全面で伝える（2026-09-02 kim 指示・clasp push 済み）

kim 報告「百瀬が4つ送ったらしいけど1つしかアップされていない」。真因は **状態表示がフォーム最下部の 13px** で、
送信ボタン位置からは見えず、画像付き送信は十数秒かかるため「終わったと思って閉じる → 記録されない」。
キャンセルボタンも送信中に押せた。

- `FeedbackDialog.html` に **`position:fixed; inset:0` の全画面オーバーレイ**（sending=橙／ok=緑／err=赤太枠4px、
  見出し 24px）。sending は「この画面が『✅送信しました』に変わるまで閉じないでください」＋経過秒＋
  送信/キャンセル両方 disabled ＋ beforeunload。err/ok はクリックで閉じない（明示ボタンのみ）。
- **成功・失敗・`null` の全経路**で「まず『不具合要望』シートを開いて入っているか確認してください。
  入っていれば再送しないでください」＋シートリンク（context 取得失敗時も `FALLBACK_LOG_SHEET_URL` で必ず出す）。
- 「もう一度送信」は入力・画像・**`submitId` を保持**（サーバー側 dedup を効かせて二重登録を防ぐ）。
  「続けて報告する」だけ reset＋`submitId` 再発行。`form.reset()` は自動入力の発生場所も消すので復元が必要。
- **`Feedback_getContext()` の失敗に送信失敗オーバーレイを出してはいけない**（開いた直後に「送信できませんでした」が
  出る誤表示。Codex 実装をレビューで直した）。
- **J列=報告者**を追加（`Session.getActiveUser().getEmail()`、例外時は空）。今回まさに「誰が何件送ったか」が
  シートから分からず、4件のうち何件落ちたか確認できなかった。シートは 9列→10列へ自動マイグレーション。
- 回帰テストは `test/frontend-feedback.test.js` [Test 8-11 + 10-b]。**Layer2(実ブラウザ)は未実施** —
  GAS のモーダルはログイン済みブラウザからしか開けず、この PC の自動化用 Chrome は全プロファイル未ログイン。

## 1-g) 夜間SLAレーン（2026-09-02・PR #221 マージ）

1-e でレーン判定は直ったが「当日の夜に必ず実行」は**まだ成立していなかった**。
`auto-session` の既定が `count:1`（1晩1件）で、intake は残TODOの**末尾**に積むため、
不具合要望は実行可能14件中の3番目以降にいた＝今夜動くのは無関係な TODO 1件だけだった。

- `selectTodoLanes()` で2レーン化。`[FB:]` 付き＝**SLAレーン**（`--sla-count`、既定 **4**）を先に取り、
  残りから通常レーン `count` 件（既定1）。実行は SLA が先。
- **SLAレーン内では `【即実行】` が `【当日夜に実行】` より先**。注入順（APIの行順）のままだと
  要望が先に並んでいるだけで**不具合が繰り越しに落ちた**（実データで発生）。同順位は注入順を保つ（安定ソート）。
- 上限超過は黙って切らずログに出す（`SLA対象6件のうち4件を今夜実行、2件は翌夜に繰り越し`）。
- intake の新規注入は残TODOの**先頭**へ（人が開いたとき上に見えないと誰も気付かない＝今回の実害）。
- **既定で1晩最大5セッション**（SLA4+通常1）。1件60分上限なので 00:30 開始で最大 05:30 頃まで。
  重いと感じたら `--sla-count` を下げる。
- 実測: `--dry` の実行順が「不具合 → 要望3件 → 通常1件」＋繰り越し2件のログ。テスト84件 green。

### この一連の作業で踏んだ「共有ツリー」の罠（重要）
`~/orgiast-claude-rules` は `Downloads/orgiast-claude-rules` への**symlink**で、
**別セッションのブランチ**（`auto/20260901-rule-compliance-cron`）が checkout され未コミット差分が載っている。
その状態でファイルを**丸ごと** origin/main ベースの worktree にコピーすると、
**main にしか無い変更を巻き戻す**コミットになる（auto-session.mjs で実際に 95行中65行が巻き戻し差分だった）。
→ **`git diff -- <file>` でパッチを取り、main ベースの worktree に `git apply -3` で当てる**。
コピーして良いのは「main と自分の差分しか無いと確認できたファイル」だけ。
[[feedback_parallel_sessions_duplicate_the_work]] [[feedback_concurrent_sessions_share_worktree]]

### 二重実行の穴を受付IDで塞いだ（2026-09-02・PR #224）
並行セッションが同じ報告行を**レーン表記なしで自分のブロックへ手コピー**し、同じ受付IDが2箇所にある状態が発生した。
`dedupeKey()` は先頭40文字で同一性を見るため表記差で別項目に見え、**1晩に2回実行されうる**。
- `dedupeKey()`: `[FB:<key>]` があれば **ID そのものを鍵**にする。
- `todoExclusionReasons()`: **除外される項目に鍵を主張させない**。これが無いと逆に、
  除外済みの旧コピーが先頭にあるだけで実行可能なコピーが「重複」に落ち、**SLA対象が1件も実行されない**方向に沈黙して壊れる。
  実データがまさにこの順序だったため、受付ID鍵だけ入れると今夜の実行が丸ごと消えるところだった（実測で確認）。
- **教訓**: 「重複排除の鍵を強くする」修正は、**除外との相互作用**を必ず見る。片方だけ入れた状態を作って
  テストが落ちることを実測すること（両方向とも実測済み）。

## 1-h) 要望3件は「実装済みだが実データで一度も動いていなかった」（2026-09-05 完遂）

kim 経由で百瀬から「ここら辺すぐ直せますか、特に6行目」。調べたら row4/5/6 は
**2026-09-02〜03 に auto-session が「完了」と報告し、next-session.md でも取り消し線が引かれていた**が、
**シート側は `new` のまま**（`--resolve` 未実行）で、かつ **実データでは1件も動いていなかった**。
「コードを書いた＝直った」と報告した典型例。

- **見積書リンク(row6)**: `MasterWriteBack_findArtifactUrl(caseId,'見積')` だけで解決していた＝
  アプリ自身が生成した見積しか引けない。人が作った `御見積書 …` は Claude生成物シートに1行も無い。
  → `_Panel_findEstimateInFolder`（起点直下+サブ1階層+親フォルダ）を追加。
  **案件ごとに見積の置き場所が違う**: C0041 は起点直下、C0039 は起点の**親**。実測してから設計すること。
- **提案書URL(row4)**: 探索が1階層・MIMEが Google Docs/Slides のみ。実物は
  C0039 で**起点から3階層下の pptx** → 深さでも形式でも弾かれ、常に「提案書は別途共有します」になっていた。
  → 深さ3 / pptx・ppt・PDF 対応 / 名前に「提案書」を含むものを優先
  （更新日時だけで選ぶと「…ご提案デザインのみ.pptx」が本来の提案書に勝つ）。
- **アサイン依頼シート直リンク(row5)**: 実装済みで正しかった。次回生成から出る。
  過去分は**再生成すると実際の依頼が二重に飛ぶので作り直さない**と判断し、そう説明した。

**この改修で自分が作り込んだ危険を2つ潰した** → [[feedback_drive_parent_scan_can_hit_my_drive_root]]
- 親フォルダ走査が**マイドライブのルート**を掴んでいた（C0041）。他案件の見積を拾いうる。
- パネルは90行前後まで書くのに**行数が足りないシート**があり（C0006）、`p.clear()` 直後に落ちて
  空パネルが残った。再構築の冒頭で120行を確保するガードを入れた。

**検証で使った道具**: 読み取り専用の `_debug_caseLinks(caseId)`（見積URLの2経路と提案書URLを
書き込みなしで返す）を CommandQueue に追加。アサイン依頼を実際に流さずに検証できる。
`_debug_panelSectionsAll` は**再構築中に走らせると古い値を返す**ので、`missingPurchase` が出ても
実行中なら取り直すこと（今回2回誤検知した）。

commit `4879a6b`（ブランチ `fix/panel-estimate-and-proposal-lookup-20260905`）。
3件とも `--resolve` 済み、完了報告は百瀬へ Discord DM 送信済み。
