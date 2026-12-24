---
name: feedback-read-real-structure-before-writing-verify-conditions
description: 委譲指示の検証条件は机上で書かず、対象の実構造を1回読んでから書く。memory の要約ヘッダを「完全一致」条件にすると空振りする
metadata:
  node_type: memory
  type: feedback
  originSessionId: 68add6c0-404d-4e6a-89b1-8c93058f227b
  modified: 2026-10-04T06:44:18.644Z
---

**Codex へ委譲する前に、対象（シート・API レスポンス）の実構造を1回読んでから検証条件を書く。**
memory に残っている列名・構造の記述は**要約**であって逐語ではない。

**Why:** 2026-10-04、購買依頼SSへの1行 append で2回空振りした。
1. 行2ヘッダを memory の記述どおり「完全一致」で照合させた → 実ヘッダは
   `対応者名前\nﾌﾟﾙﾀﾞｳﾝから選択`、`★依頼する種類（購入に際して…対応費用）`、`購入物の予算(なければ未記入)`、
   `送り先の指定`（memory は「送付先の指定」）で4列ズレ、書込前に停止。
2. 「P列以降が空であること」を完了条件にした → **V・W・Z はチェックボックス列**で、
   行を追加すると既定値 `false` が自動で入る。append 自体は成功しているのに「失敗」と報告された。

どちらも Codex の判断は正しく、**間違っていたのは監督が机上で書いた検証条件**。
実害は無かったが往復が2回増えた。

**How to apply:**
- ヘッダ照合は **先頭一致＋正規化（空白・改行・全角半角）** にする。完全一致は使わない。
- 「他の列が空であること」を条件にしない。チェックボックス・数式・条件付き書式が既定値を入れる。
  見るべきは **自分が書いた範囲だけが変わったか**（`updatedRange` と、書込前後の既存行の一致）。
- 委譲の前に read-only の1手（対象シートの行1〜2だけ取得する等）を挟む。その1手のほうが安い。

関連: [[feedback_sheet_column_resolution_by_header]] [[feedback_stored_column_index_goes_stale]]
