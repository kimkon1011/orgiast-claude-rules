---
name: project-booth-panel-phase-grouping
description: ブース制作アプリ実行パネルの6フェーズ化(第四廃止)・折りたたみ・済チェック。2026-08-26 本番稼働、全8パネル移行済
metadata:
  type: project
---

# ブース制作アプリ 実行パネル V3（6フェーズ・折りたたみ・✅済）

2026-08-26 実装・本番稼働。仕様書 = booth リポジトリの `codex-task-phase-grouped-panel.md`（+`-fix.md`）、
bound 側 = `codex-task-panel-v3-onedit.md`。実装 Codex / 設計・verify Claude。

**kim の判断**: 第四フェーズ廃止→第三へ統合で6段階。**適用範囲は実行パネルのみ**、master `task` シートの
123タスク行・21案件の進捗列は変更しない。✅の意味は「自動✅＋手動上書き」。

## レイアウト（V3 / マーカー `BOOTH_PANEL_V3`）
可視6列 `A=▶実行 B=✅済 C=機能 D=どのタスクの時 E=結果 F=状態(+実行日時)` / 隠し `G=command+パネルメタ H=args I=noCase J=featureKey`。
🔴 **可視7列にしてはいけない**。`G1:G5` のパネルメタ(マーカー/ラベル/blockStart/caseId/更新日時)と衝突し、
`_Panel_gidMap`/`_Panel_findByLabel`/`Panel_selfTest`/`PanelBackfill`/bound `_TaskButtons_findPanel` が全部壊れる。
「構築済み」判定は `J6` の `__PHASE__` 前方一致（V2 は `G6` の command 非空）。フェーズ見出し行は J に `__PHASE__:<key>`。

## フェーズと機能割り当て
`common(7) / sales(3) / p1(3) / p2(11) / p3(5) / onsite(1) / after(4)` = 34。単一ソースは `src/PanelPhases.js`。
**当日案内4件は `p3`**（`onsite` ではない）。master task の【第4ﾌｪｰｽﾞ】の実体が「発送チェック/PDF化/印刷/【7日前】スタッフ連絡/
ネガティブチェック4」＝本番前の最終チェックで、当日案内は本番1週間前に送る作業だから。
`onsite` は自動機能ゼロなので `onsitePlaceholder` の案内行1つだけ置いている。

## ✅の永続化
正本は master SS の隠しシート **`_パネル進捗`**(caseId/eventLabel/featureKey/done/source/updatedAt/updatedBy)。
パネルは `p.clear()` で作り直されるのでセルだけに持たせると消える。手動(manual)は自動(auto)より強い(`PanelProgress_mergeEntry`)。
**`PanelProgress_applyManual` は caseId が空で呼ばれる**(bound の simple onEdit は eventLabel しか知らない)ので
`_JobQueue_resolveCase` で解決する。これを入れないと `PanelProgress_upsert` が `{skipped:true}` を返して
**手動✅が無言で捨てられる**(画面には✅が付いたまま残るので誰も気付けない)。

## 実装中に踏んだ罠（再発防止）
1. **見出しの n/m が必ず古くなる**: 冒頭で `PanelProgress_load`→見出し描画、最後に `Panel_backfillResultLinks` が
   自動✅を書くため、見出しは埋め戻し分だけ古い。実機で全見出し `0/N` なのに✅が10個(=backfilled:10)の状態を確認。
   → backfill 後に再 load して見出しセルだけ書き直す。
2. **現在フェーズは会期日から逆算する**。案件一覧 G列は `BulkImportFromTaskMgmt.js` が全案件に `2` を固定で
   入れて以来メンテされていない定数。使うと全案件が同じフェーズで開く。`Panel_phaseKeyFromDates` が純関数。
3. **フェーズ化で再構築が重くなる**: 描画ブロックが2→7になり1枚3分45秒→(一括化して)約2分。
   `Panel_rebuildAllCasePanels` は既定 limit 2 + `Panel_shouldStopRebuilding(elapsed, lastPanelMs, 270000)` で
   「直近1枚の実測×1.3」を見て次を始めるか決める。開始前チェックだけだと4分29秒開始の1枚が6分制限を超える。
4. Codex CLI は **cwd 外のリポジトリに書き込めない**(WSL サンドボックス)。bound 側は `--cwd` を別に立てる。

## 併せて直した既知バグ
「▶をチェックすると TRUE のまま残り以後押しても無反応」= `_ジョブキュー` に `待機`/`実行中` のまま取り残された
古い行に重複判定が永久にヒットしていた。**受付30分以内の行だけ**を重複とみなすよう修正
(`JobQueue_findDuplicate(jobs, panel, row, nowMs)` / bound `_TaskButtons_isActiveDuplicate`)。

## 検証コマンド（読み取り専用）
`_debug_panelPhaseState(caseId)` → フェーズごとに `{phaseKey, headerRow, headerText, collapsed, doneInSheet, total}`。
`isCollapsed()` はセル値として読めないのでこれで確認する。

## デプロイ
**booth を先、bound を後**。bound の `_TaskButtons_placeholder` が V3 マーカーを打つので、逆順だと
V2 のままの booth がそのパネルを見失う。
2026-08-26 時点で **別セッションが booth リポジトリで作業中**(EquipmentSpec/ModuleFit/EquipmentImages/OwnedEquipment/Phase5_Qna が未コミット・未デプロイ)。
`clasp push` はプロジェクト全体を送るので、**`clasp pull` した本番ツリー + 自分の変更ファイルだけ**を別ディレクトリに
組んで push した。[[feedback-concurrent-sessions-share-worktree]]

## 索引の要約
- 可視7列で壊れる・✅パネル進捗正本・触る前に読む
