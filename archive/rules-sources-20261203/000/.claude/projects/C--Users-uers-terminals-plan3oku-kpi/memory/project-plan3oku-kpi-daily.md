---
name: project-plan3oku-kpi-daily
description: KPI毎朝集計 kpi_daily.py の所在・集計ルール・未決事項（2026-11-13 作成、011 PC の代行）
metadata:
  node_type: memory
  type: project
  originSessionId: 12bb09ea-2457-4576-9d5d-a667ce06d364
  modified: 2026-11-13T03:59:21.173Z
---

`C:\Users\uers\terminals\plan3oku-kpi\kpi_daily.py`（Python標準ライブラリのみ）が `fetch_sheets.mjs`（nightly-repo/tools/lib の readSheet・DWD 読み取り）を呼び、`terminals\plan3oku-kpi.md` / `.csv` / `history\YYYY-MM-DD.json` / `duplicates.csv` を出す。タスクスケジューラ登録は未実施（手順は同フォルダ README.md）。

集計ルール（2026-11-13 確定・取り消し可）:
- 問い合わせ = オージャスト系フォーム元明細11タブ（オージャストHP 等）の日付列。統合/未対応/集計/東邦系/採用応募/受電タブは除外。
- 案件 = 「案件一覧」A列が `第22期…`。受注 = B列 確定/納品完了。提案 = Aヨミ/確定/納品完了（説明タブに定義なし、定義の根拠は「プルダウン設定」D列のみ）。金額 = P列「売上」（税区分は不明）。
- 請求コード（I列）が重複している行は1件として数え、先頭行を採用する（金額は合算しない）。I列が空の行は別件として扱う。
- 当日増減は、自分の日付より前の最新の履歴 JSON との差分で出す（同じ日に再実行しても安全）。

**Why:** 2026-11-13 の値は、問い合わせ138件、提案32件、受注32件、受注額20,694,144円。第22期に Aヨミ の行が無いため、提案数が受注数と同じになる。また、問い合わせ数には営業メール・スパムも含まれる。この2点は kim の判断待ち。
**How to apply:** 再実行・改修の前にこのルールを前提にする。Codex に渡すときは `--cwd` を出力先の親（`C:\Users\uers\terminals`）にする。`--cwd` の外には sandbox から書き込めない（2026-11-13 実測: Read-only file system）。
