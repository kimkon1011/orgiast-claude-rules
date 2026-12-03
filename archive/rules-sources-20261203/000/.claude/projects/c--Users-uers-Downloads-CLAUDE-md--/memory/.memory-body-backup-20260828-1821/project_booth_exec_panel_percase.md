---
name: project-booth-exec-panel-percase
description: ブース制作アプリ 実行パネルを案件ごと専用パネル+ジョブキュー化した構成(複数人同時利用の衝突解消)。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 45dabc0f-a248-423b-a2a5-192ed6f3d889
  modified: 2026-08-26T04:12:48.749Z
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
