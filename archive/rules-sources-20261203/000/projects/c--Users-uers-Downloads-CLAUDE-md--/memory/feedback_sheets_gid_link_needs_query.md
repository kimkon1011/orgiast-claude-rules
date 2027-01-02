---
name: feedback_sheets_gid_link_needs_query
description: "Sheets の特定タブへのリンクは ?gid=N#gid=N 形式にする。#gid= だけだと既に開いているタブがある時に移動せず「ラベルと飛び先がちぐはぐ」になる"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 24434578-4e9c-4f85-9a95-baeee576da2b
  modified: 2026-09-03T12:03:47.044Z
---

Google Sheets の**特定シート(タブ)を開くリンクは `…/edit?gid=N#gid=N`**（クエリ＋フラグメントの両方）で組む。`…/edit#gid=N` だけだと、**同じスプレッドシートを既に開いているタブがあるとフラグメント変更として扱われ、目的のシートへ移動しない**。

**Why**: 2026-09-03、ブース制作アプリで kim から「リンク先がちぐはぐ」と報告。3本のリンク(実施計画書/提案書/画像プロンプト)が全部無関係なタブ(task / アイテムリスト提案)を開いていた。src 全体で 28 箇所が `ss.getUrl() + '#gid=' + sheet.getSheetId()` と自前連結していた。Sheets 自身が出す URL は `?gid=N#gid=N`。

**How to apply**
- URL 組み立ては**ヘルパー1本に寄せる**（`PanelLinks_sheetUrl(ss, sheet)` / `_PanelLinks_composeSheetUrl(base, gid)`）。`'#gid=' +` の自前連結が src に残っていないことを**テストで退行防止**する
- `/a/{domain}/spreadsheets/` 形式（Workspace パス）も対象に含める。`docs.google.com/spreadsheets/` だけを見る正規表現は取りこぼす
- **gid を持たない「ファイルを開くだけ」の URL に具体的なラベル（例「実施計画書」）を付けない**。開くと直前に見ていた無関係なタブが出る。gid 付きリンクが1本でもあるなら、gid 無しリンクは出さない
- ラベルは戻り値の `*SheetName` など**実シート名から作る**。機能をまたいだ固定ラベル（`proposalSheetUrl → '提案書'`）は、別機能では中身と食い違う
- **既存データの是正を忘れない**: 記録済みシートの URL 列とパネルのセルは古い形式のまま残る。是正コマンドを作り、dryRun → 実行 → read-back で確認する
- **セルのリンクを直す時は「表示文字」も直す**。`getValues()` はリンク URL ではなく表示文字を返すので、リンクだけ更新すると後続の backfill が旧 URL を書き戻す（実測で1往復ムダにした）
- RichText のリンク配列を組む関数の契約（`{label, url}` か `{text, url}` か）を取り違えると、セルに `undefined` と書かれる。**是正処理は必ず read-back して目視相当の確認をする**

関連: [[feedback_gas_six_minute_budget_split]] [[project_booth_task_ledger]]
