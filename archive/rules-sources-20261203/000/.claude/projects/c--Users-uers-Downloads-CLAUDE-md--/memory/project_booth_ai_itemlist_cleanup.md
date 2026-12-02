---
name: project-booth-ai-itemlist-cleanup
description: ブース制作アプリのアイテムリストAI直接記入の点検。削除範囲はkim確認待ち（AskUserQuestion未回答で停滞）。削除スクリプトdry-run検証済み・担当確認文面作成済み・宛先は百瀬かなうに確定済み。MED 10/7会期のため回答期限は10/6。2026-10-06
metadata:
  node_type: memory
  type: project
  originSessionId: d2d4bb36-13ba-4e8b-85e6-7437db8885ab
  modified: 2026-10-05T18:10:31.954Z
---

# アイテムリスト AI記入行 削除 — kim確認待ち（2026-10-05時点）

元依頼(2026-10-04): AI記入行の点検＋他案件のAI記入があれば削除。調査完了したが、削除範囲のAskUserQuestionが未回答のまま停滞。

**Why:** 未ピック13行のうちIRY(阡周会11/2)の7行はLED電飾等の主要品目で**人の正規行と重複していない**（MACPのような二重登録と違い、消すと本番品目が消える）。MED NO=2も10/7会期で未承認のまま購買部未送信。このため削除はkimの範囲確定待ち。

**How to apply:**
- 正引きは `C:\Users\uers\.claude\scratchpad\airows-4553f0f4\状態と確認事項.md`（read-back結果・確認事項・担当文面）。
- 削除は `node C:\Users\uers\.claude\scratchpad\airows-4553f0f4\delete-airows.mjs dup|all [--exec]`（dry-run検証済み・NO+P列マーカー`手配物(購買部依頼)`で再検証→deleteDimension下から）。
- **NO列は重複あり**。行の正体はPマーカーで判定し、NOだけで探さない（2026-10-05実測: MED NO=20/39が人とAIで二重存在）。
- 並行未解決: Phase_ProcurementRequest.js:240-242「手配物リストを作る」が今もアイテムリストへ直接書く（修正方針もkim確認待ち）。
- **2026-10-06 再検証・名寄せ完了**: dry-run dup/all で13行すべて前提一致・手動編集なしを確認。担当確認文面の宛先は3案件とも**百瀬かなう**（MED=スタッフタブ担当社員、GRE=当日責任者、IRY=議事録の社内側唯一の参加者）。MEDは設営10/4-10/6・会期10/7のため kim の回答は 10/6 中が期限。

関連: [[feedback_sheet_reference_by_id_never_row_number]]
