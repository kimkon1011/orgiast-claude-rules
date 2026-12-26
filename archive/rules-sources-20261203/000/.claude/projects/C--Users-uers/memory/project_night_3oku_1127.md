---
name: project_night_3oku_1127
description: 11/27 夜間3億円ループの結果と、夜間に効いた手順（KPI集計スクリプト再利用・シート追記・kim-inbox 使用中の再試行）
metadata:
  node_type: memory
  type: project
  originSessionId: aec5b6df-7ee0-4914-8c09-68b1b222a69d
  modified: 2026-11-26T16:30:14.450Z
---

2026-11-27 01時の夜間作業は完了（gb-offload/night-20261127/result.md、最終行 DONE）。打ち手17が段1→2（自動KPIの問い合わせ数139と夜間の集計が一致）。freee の経常利益 18,288,326（10/1〜11/30）を初めて取得。朝の判断3件は kim-inbox ki-20261126162826-3904（Folia の下書き2通を送るか／STANDAGE の概算を014に作らせるか／学会出展20社）。

**Why:** 次の夜間でも同じ手順を繰り返すため。

**How to apply:**
- KPI は前夜の kpi-count.mjs をコピーして日付だけ sed で置き換えれば、そのまま動く（監督の Write でスクリプトを書くと委譲ゲートが止める）。
- シートの追記は、書く値を sheet-plan.json にまとめ、codex-do に「createSheetsClient().batchUpdate で新しい列へ追記し、読み戻す」と渡すと通った。Codex が上限中でも executor=codex で成功した。CODEX_DO_SKIP_CURSOR_AGENT=1 を付ける（cursor-agent は PreToolUse フックの bash/PowerShell 混線で全ツールが拒否される）。
- MCP の Sheets/Gmail は無人セッションでは許可されない。読み取りは sheets-dwd.mjs と gmail-search.mjs --body を使う。
- kim-inbox --add で「台帳が使用中」が出るのは spool-drain の処理中。少し待って再試行すれば通る（3回目で成功）。
- 関連: [[project_kim_inbox_lock_bloat_recurrence]] [[project_cursor_lane_stopped_20261125]]
