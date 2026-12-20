---
name: project-booth-exec-panel-percase
description: ブース制作アプリ 実行パネルを案件ごと専用パネル+ジョブキュー化した構成(複数人同時利用の衝突解消)。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 45dabc0f-a248-423b-a2a5-192ed6f3d889
  modified: 2026-11-06T00:16:06.145Z
---

# ブース制作アプリ 実行パネル = 案件ごと専用パネル + ジョブキュー (2026-08-21 実装・本番稼働)

## ✅ onEdit 経路の受入確認 合格 (2026-08-26) と、そこで出た未修正バグ
人が本番の ▶ を押す導線を実測。パネル `🚀医療法人阡周会様 病院の外壁イルミネーション装飾・施工依頼`(gid 2001851141)
行12 `🧾 手配物リストを作る`: 受付 12:46:12 → w1 開始 12:46:50 → **完了 12:48:26**、
D列に RichText 2本 / E列 実行日時 / F列 完了メッセージまで書き戻し済み。**押下→キュー→worker→書き戻しは完走する。**

**未修正バグ: 押下が無反応のまま A列のチェックが TRUE で残る行がある。**
同じパネルの 行6 `📥 最新の打合せ・メールを取り込む` は 12:31 時点 FALSE → kim の押下後に
**A6=TRUE / D・E・F 空 / キューに行なし**（＝受け付けられていない）。成功した行12 も A12=TRUE のまま。
疑い: `TaskButtons.js` の `onEdit` 冒頭 `e.value !== 'TRUE'` 判定と `G1 !== PANEL_MARKER || row < 6` の
**沈黙 return**（トーストも出さずチェックも外さない）。チェックが残ると次の押下は「外す操作」になり
onEdit が発火しない＝**「▶ を押しても動かない」の再発源**。切り分けには「外す→入れる」で
トースト有無・F列 `⏳ 順番待ち` の有無・押した端末(PC/スマホ)を見る。
**この bound script は GCP プロジェクト未設定で `clasp logs` が `GCP project ID is not set` で失敗する**ので、
Apps Script 実行ログで原因を詰めるなら先に GCP 紐付けが要る。

## 検証を速くする実測メモ (2026-08-26)
- master 全タブの gid は `_debug_listSheetsBySs(<master ssId>)` で一発。**パネルへは `…/edit#gid=<gid>` で直リンクでき、
  kim にタブを探させなくて済む**（索引の D列「🚀 開く」を踏ませる案内は不要）
- パネルの行構成: 5行目ヘッダ `▶実行/② 機能/どのタスクの時に使うか/③ 結果/実行日時/状態`、機能は6行目から。
  行の中身は `_debug_readExternalSheet(ssId, gid, "A5:I13")` で読める（**シート名でなく gid を渡す**）
- 稼働案件11件すべてに `🚀…` 専用パネルあり（Trip.com=1574274988 / W2=506494066 / メディアネットワーク=1796196845）

[[project-booth-production-app]] の実行 UI を作り替えた。kim 依頼「実行パネルがひとつなので複数の人が複数の案件をするときにぶつかる」。
方式は kim が選択（案件ごとに専用パネル）。実装 Codex / 設計・レビュー・実機検証 Claude。
booth commit `5a8849a` + `0c714fc`、master bound commit `fbaa5a9`。

## 直した衝突（旧構成の実害）
1 枚の `🚀実行パネル` を全員で共有していたため:
- **B3(対象イベント)が共有** → A が選んだ直後に B が切り替えると A の ▶ が別案件で走る（2026-08-16 の誤案件生成と同型）
- **機能行が共有** → 同じ機能を 2 人が押すと F 列が上書きされ先の予約が黙って消える
- 結果リンク・📎議事録欄・🐛不具合欄も共有で混ざる

## 新構成
- master `🚀実行パネル` は**案件を選ぶインデックス**に変更（A列▶開く / 社名 / イベント名 / 専用パネルリンク / 会期 / 最近の実行）。会期順、終了案件は下部セクション
- 案件ごとに `🚀<社名> <イベント名>` シート。**識別はシート名でなく G1=`BOOTH_PANEL_V2` / G2=イベントラベル / G3=blockStart / G4=caseId / G5=生成日時**（改名に耐える）。B3 は固定表示（プルダウンではない）
- master `_ジョブキュー`(hidden) に 1 押下 = 1 行 append。列 A..P = jobId/受付/依頼者/パネル名/行/イベント/機能/command/args/noCase/状態/開始/終了/URL/メッセージ/worker
- **master 側は受付だけ**（onEdit でキューへ append・インデックス描画・プレースホルダ作成）。パネル生成・実行・書き戻しは全部 booth 側。機能定義の単一ソースは booth `src/MasterPanel.js` の `_Panel_features()`（旧構成は master と booth の 2 箇所に定義があり手で同期していた）
- 実行は `JobQueue_worker1` / `worker2`（各毎分・最大2並列）。**同一パネル(=同一案件)は直列**、**同一依頼者は1件ずつ**（連打で他人を待たせない）、15 分で stale 回収。`JobQueue_housekeep` 03:40
- 同一案件の同じ機能を 2 人目が押すと重複予約せず「既に実行中です（依頼: xxx / HH:mm）」を toast。**row<=0 はシステムジョブ扱いで重複を許す**

## 実機検証で確認したこと（2026-08-21）
- 別案件 = w1/w2 で並行 / 同一案件 = 待機で直列（e2e-c 完了 05:48:39 → e2e-a 開始 05:49:30）/ 依頼者別に公平
- `Panel_selfTest` は `ngCount 0` `panelBlockDrift 0`。パネル 7 枚、稼働イベント 27 件
- インデックスの read-back は **master SS を Drive `download_file_content` で CSV export** すると先頭シート = インデックスなのでそのまま読める（検証が速い）

## 触るときの注意
- 機能を 1 つ増やす: `_Panel_features()` に追加 → `_cmdQueue_commands()` に実行関数 → `Panel_rebuildAllCasePanels()`（既存パネルのみ・1 回 limit 枚・remaining を見て再実行）
- パネル生成は**新規作成しない**運用（開いた案件だけ作る + 会期終了 +30 日で自動非表示）。先行作成は `Panel_precreateActive(1)` の自己継続チェーン
- `Feedback_submitFromPanel` / `Meeting_linkTranscript` は `_JobQueue_currentPanel()`（実行中ジョブのパネル名）を見る。固定名に戻さない

## 結果セル(D列)は必ずリンクにする (2026-08-21 追加・commit 814a9ff/50be1fe/941ad56/2e27721)
kim 指摘「完了 (リンクは Claude生成物 シート参照) だとシートを探すのが大変」。真因は結果 URL の取り出しが
`docUrl || slidesUrl || url || estimateSheetUrl` の **4キー限定**で、`sheetUrl` / `proposalSheetUrl` /
`scheduleSheetUrl` / `checkSheetUrl` / `itemListUrl` / `purchaseSheetUrl` 等で返すコマンドが全部
フォールバック文字列に落ちていたこと（**URL は取れているのに書いていなかった**）。
- `src/PanelLinks.js` の `PanelLinks_collect(ret)` が **末尾 `Url` のキーを総なめ**して拾う。
  返却キーを増やしても勝手に拾われる。**列挙式に戻すと同じ漏れを再発する**
- 複数生成物は `PanelLinks_write` の RichText で 1 セルに並べる。**`setWrap(true)` 必須**（D列は既定で折り返さず
  説明文の下のリンク行が見えない）。HYPERLINK 数式は 1 セル 1 本しか持てないので RichText に統一した
- 過去分の埋め戻しは `Panel_backfillResultLinks({dryRun,includeEmpty,caseId})`。出所は master「Claude生成物」シートの
  `(caseId, 種別)`。**`Panel_rebuildCasePanel` は D 列を全クリアする**ので旧テキストは残っておらず、
  実運用では `includeEmpty:true`（空セル）が主対象。数式セルは `getFormulas()` で除外（row21 の常時リンクを壊さない）。
  F列(状態)は書かない（実行していないのに ✅ 完了 は嘘）
- read-back verify は `_debug_panelResultCell(caseId|ラベル, row?)`（表示文字・数式・リンク先 URL・状態を返す）。
  enqueue は `_debug_panelEnqueueByCase(caseId, featureLabel)`。**イベントラベル文字列の完全一致に頼るな**
  （`Panel_simulateCheck` に手打ちラベルを渡すと不可視文字差で「イベント特定失敗」になる。実際に2回失敗した）

### 再構築でリンクが消える → 再構築の最後に貼り直す (2026-08-23 / commit fecefbe・9b297b9・8586d06)
`Panel_rebuildCasePanel` は D 列を消すので、**貼ったリンクはパネルを作り直すたびに空へ戻る**
（08-21 に貼った 4 件が 08-23 の dry-run でまた対象に戻っていて発覚）。再構築の最後に
その案件だけ `Panel_backfillResultLinks({dryRun:false, includeEmpty:true, caseId, sheetName})` を呼ぶ。
実測: `_debug_panelRebuildByCase('C0039')` の戻り値が `backfilled: 4`。
- **`sheetName` を必ず渡す**。渡さないと backfill が全パネルを走査し、`Panel_rebuildAllCasePanels`
  （既定 limit 6）経由で 6 分制限に達して **processCommandQueue が毎分落ち、コマンドキューが止まる**
  （2026-08-23 に実際に約 3 分止めた）。退行防止 assert を test に入れてある
- `Panel_rebuildAllCasePanels` はホワイトリスト経由だと **引数が渡らない**（`function () { ... }` 定義）。
  `{limit:2}` を送っても既定の 6 枚が再構築される
- 打診文・当日案内・設営撤去手順・搬入出計画は種別を config の `displayName` から組み立てる。
  **`_PARTY_CONFIG`**(打診文, `_ASSIGN_BRIEF_CONFIG` という名前は存在しない) / `_DAY_BRIEF_CONFIG` /
  `_OPS_PLAN_CONFIG` / `_CONSTRUCTION_PLAN_CONFIG`。args は**パネルの H 列**にある
- スライド版の括弧が **ConstructionPlan=半角 `(スライド版)` / OperationsPlan=全角 `（スライド版）`** で
  揃っていない。探す側で両方見る

### 3行目のレイアウト = A3:B3 ラベル / C3:E3 案件名 (2026-08-21〜23 / commit 50d2d0c・8981424)
kim 指摘「A3セルが切れてる」。A 列は 50px なので `この案件専用パネル` が「月パネル」に切れていた。
- **A3:B3 結合 = ラベル `この案件専用パネル：`**（末尾は全角コロン。kim 指定「そのほうが見やすい」）、
  **C3:E3 結合 = 案件名**。アプリを開くリンクの数式も `ENCODEURL($C$3)` に追随させる（`$B$3` に戻さない）
- 旧レイアウト(案件名 B3)のパネルが残っていても壊れないよう **`_Panel_eventCell(sheet)`** が
  「A3 が2列以上で結合されていれば C3、でなければ B3」と自動判定する。`_MasterQueue_poll` の
  プルダウン同期はこの helper 経由。※同 poll が見ているのは**旧 `🚀実行パネル`**（案件パネルではない）
- レイアウト変更後の read-back verify は **`_debug_panelRow3All`**（引数なし・G1 マーカーで全パネル走査 →
  値/結合範囲/案件名セル位置/HYPERLINK 数式を返す）。**`_debug_readCellsBySs` にシート名を手打ちすると
  絵文字入り名の不一致で `sheet not found` になる**（実際に失敗した。名前を引数に取る debug コマンドは避ける）
- 既存パネルへの反映は `Panel_rebuildAllCasePanels` を**2回**（既定 limit 6 / 対象10枚）。
  戻り値の `remaining` が 0 でなくても、2回目は古い順に選ぶので 2 回で全枚数が回る

## 索引で「パネルが無い・開かない」型の4原因 (2026-10-29 実測・W2 春の問い合わせ)
社員（白川さん）が「W2様の実行パネルが無い」と質問。本番索引を `_debug_readCellsBySs` で読むと D列の不備が4型あった:
1. **未作成で D列が空欄**（10件）: パネルは ▶開く 押下時だけ作られ、`Panel_precreateActive` は**どのトリガーからも呼ばれていなかった**。空欄だと「押せば作れる」が伝わらない
2. **社名修正でラベル不一致**: G2 ラベルだけで識別するため、task の社名を「ファインスチール→ファインスティール」に直しただけで、パネル(gid 38407224, G4=C0041)が索引から外れた。**同じ案件は G4(caseId) で突き合わせて G2 を貼り替える**
3. **同じ案件のパネル2枚**: W2 秋 (506494066 / #82=1700429932, どちらも C0034)。索引は後者、bound `_TaskButtons_findPanel` は先頭一致＝前者を返し、経路で別シートを見ていた
4. **非表示パネルへのリンクは死んでいる**: `Panel_hideFinishedPanels(30)` で隠したシートにも `#gid` リンクを張るが、スプレッドシートは非表示シートへ移動しない。アフター対応中のグリーンエナジーも開けなかった
対策は `Panel_planReconcile`（純関数: 完全一致→caseId 一致で relabel→重複は G2 を `(重複・旧)` にして退役）、索引 D列を空欄にしない（リンク／📦しまってあります／⚙未作成）、▶開くで再表示、夜間 housekeep から precreate（終了案件も）、直近14日に使ったパネルは隠さない。
検証: `_debug_panelIndexAudit`（dryRun）で missing/hidden/relabel/retire がゼロか見る。
**2026-11-06 実測: 本番 `MasterPanel.js` だけが修正前の版で上書きされていた**（`_debug_panelIndexAudit` が `Panel_reconcilePanels is not defined`）。
同時に push した CommandQueue/JobQueue/Feedback は残存＝**古い MasterPanel.js を持つ作業コピーから誰かが push した**。発生元は未特定。
再反映済み。booth を push する前は必ず「本番 pull ＋自分の変更だけ」で組み、`_debug_panelIndexAudit` が ok:true になることを反映後に確認する。
bound の正本 `Downloads/reブースタスク進捗管理表-bound` にも本番版をコミット済み（commit は remote 無し）。

## 索引の要約
- 複数人同時の衝突解消。**チェックTRUEで残り押下無反応**のバグ未修正。触る前に読む

## パネルの行構成と、書き込み経路が2本あること（2026-09-02 追記・実測）

**列は A=▶実行 / B=✅済 / C=②機能 / D=どのタスクの時に使うか / E=③結果 / F=状態**。
V3 かどうかは **`G1` の値が `BOOTH_PANEL_V3` か**で判定する（`_PANEL_MARKER_V3`）。
旧レイアウトは D=結果 / E=日時 / F=状態 なので、**列を直書きすると V3 でずれる**。

2026-09-02 に `CommandQueue.js` が V3 判定を持っておらず（`isV3` の参照が0件）、結果を常に
D列固定で書いていたのを修正した。V3 パネルでは「どのタスクの時に使うか」の説明文が結果で
上書きされ、③結果欄に日時が入っていた。`JobQueue.js` は正しく分岐していた。
**同じパネルに書き込む経路が2本ある**（パネルの ▶ = JobQueue / コマンドキュー = CommandQueue）ので、
片方だけ直すと直ったつもりで直っていない。共有ヘルパー `PanelLinks_writePanelOutcome()` に寄せた。

**行番号**: 5行目に案件情報行（開催日/会場/実施計画書/見積書/制作フォルダ）を追加したため、
見出しは6行目・機能行は7行目以降。`PANEL_HEADER_ROW` / `PANEL_FIRST_FEATURE_ROW` で定数化済み。

## 新機能を足したら `Panel_rebuildAllCasePanels()` を必ず流す（自動では移行しない）

**パネルの定期再生成トリガーは存在しない**。明示的に呼ばない限り既存パネルは旧構成のままで、
新しい行や新機能ボタンが永久に出ない。`MasterPanel.js` の冒頭にも明記されている。

- 1回の呼び出しで **2件しか**再生成しない（GAS 6分制限対策）。全件流すには繰り返し投入する
- 戻り値の `remaining` は**グローバルな残数ではなく**「その回で処理しなかった数（targets − batch）」。
  残数と誤読しない。選択順は「最終再生成が古い順」なので、繰り返せば必ず全件に行き渡る
- `targets` は「**非表示でない** かつ **G2のラベルが現在の task シートのイベント一覧にある**」パネルだけ。
  2026-09-02 実測でパネル総数19に対し targets は11（差の8枚は終了・削除済みイベントの履歴パネル）

## 「Claude生成物 シート参照」と書く前に、記録できたか確認する

リンクも `panelResult` も無いコマンドが、`MasterWriteBack_recordArtifact()` の成否を確認せずに
「完了 (リンクは Claude生成物 シート参照)」と書いていた。同関数は失敗を握りつぶすので、
**記録されていないのにシートを見に行かせる嘘表示**になっていた（社員から2件報告）。
記録できた時だけ `MasterWriteBack_artifactSheetUrl()` でリンクにし、できない時は案内しない文言にした。

関連: [[project_booth_cost_profit_ledger]] [[feedback_execute_verify_before_done]]

## アサイン依頼への提案書URL追加は解決済み（2026-09-03 確認・実装は2026-09-01/02）

kim不具合要望「アサイン依頼の文章に提案書URLがなく受け取る側がすぐ見れない」(`fb-1787887803441-eykir8lm`)は、
`src/Phase_AssignRequest.js` の `_AssignSheet_findProposalUrl(c)`（プロジェクトフォルダ+1階層下を走査し
ファイル名に「提案」を含む最新の Doc/Slides を返す）で解決済み。`master`(`feat/booth-feedback-6items-20260902`→
commit `66412e0`)に、Discord通知・先頭挿入・依頼者名解決とセットで統合されている。**本番 GAS へも `clasp pull` で
byte-identical(改行コード差のみ)を実測確認済み**。

未マージのローカルブランチ `fix/assign-request-links-20260901`（commit `4664e43`・2026-09-01作成）は
この機能の初版のみを持つ**旧実装**で、master が上位互換のため削除候補（機能欠落なし、diffで確認済み）。
今後「提案書URLがアサイン依頼に無い」で再度着手しようとしたら、このブランチではなく master が正でこの節を読むこと。

**未検証で残っている点**: `clasp run` によるライブ dryRun 実行は Apps Script API 実行権限未許可で失敗する
（`script.google.com/home/usersettings` で有効化が必要・kim の手作業）。実案件での動作は
コードロジックの読解と単体テスト(`node --test test/`全green)でのみ確認しており、
実データでの `_AssignSheet_findProposalUrl` 動作(実際に提案書が見つかるか)は未実機検証。
**ただし `clasp run` に頼らない実機検証手段が別にある**: [[feedback_booth_drive_cmdqueue_enables_live_verify]]
（Drive の cmd queue フォルダに `cmd_*.json` を置くだけで `CommandQueue.js` ホワイトリストの
任意の関数をライブ実行し、結果を読み取れる。kim の手作業不要）。

## 結果セルの旧文言リンク埋め戻しを毎晩自動化した (2026-09-03 / commit dce99e5・295d00b)

kim不具合要望「E16セルのClaude生成物って書いているのリンク貼ってほしい」(`fb-1788330663087-b82fg044`)
対応。実測(`_debug_readCellsBySs`)で該当セルは既に空欄に戻っていた(別再構築で一度クリア済み)ため、
その場での書き戻しは無かったが、根治は2点:
1. `Panel_backfillResultLinksNightly()`(`PanelBackfill.js`)を追加し、毎日4:10に**全パネル**を
   `Panel_backfillResultLinks({dryRun:false, includeEmpty:true})` で自動掃除するトリガーを
   `Admin_installTriggers()` に追加。**Drive cmd queue経由で`Admin_installTriggers`を実行し、
   kimの手作業無しでトリガー登録済み**（`created:["Panel_backfillResultLinksNightly"]` を実測確認）
2. `PanelBackfill_plan` が **同期系コマンド（`BulkImportFromTaskMgmt_run` 等、成果物マッピングを
   持たないコマンド）の旧文言セルも**、`MasterWriteBack_artifactSheetUrl(caseId)` 経由で
   「📄 Claude生成物シートを開く」リンクに書き換えられるようにした。**空セルには絶対に書かない**
   （実行していないのに完了したように見せる嘘表示を再発させないため、テストで固定済み）
- ライブ実行パス（`JobQueue.js`/`CommandQueue.js`）は 2026-09-02 時点で既にリンク化済みだったため、
  今回の2コミットは「バックフィル(過去分の掃除)」側の穴を塞ぐもの。今後は▶を押した瞬間もしくは
  毎晩4:10のどちらかで、旧文言セルは残らない

## 結果セルは必ず「実際の書き込み先」を指す (2026-09-21)
成果物 Doc を作らず**実施計画書(zissi)のシートへ直接書く**コマンドがある(搬入出計画→`搬入出計画`シート、
提出書類→`Claude_提出書類チェックリスト` 等)。旧実装は Claude生成物シートしか見ず、そこに記録が無いと
`完了（このコマンドは成果物リンクを返しません）` とだけ書いていた＝**kim が「どこを見ればいいの？」で止まる**。
`PanelLinks.js` の `PANEL_ZISSI_OUTPUT_SHEETS`(コマンド→zissi シート名、26件) + `PanelLinks_zissiOutputLinks()` で、
**実在するシートだけ** `?gid=N#gid=N` 形式でリンクする。過去セルは `Panel_backfillResultLinks({dryRun:false})` で復旧。
新しく「zissi へ直接書くコマンド」を足したら、この対応表にも足すこと（足さないと同じ迷子が再発する）。
