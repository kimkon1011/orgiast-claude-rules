---
name: project_morning_batch_20261125
description: 11/25 朝バッチ異常4件の原因と処置（WindowSpawnWatch 再起動済み・InternalAudit は指示書のみ）
metadata:
  node_type: memory
  type: project
  originSessionId: d56a0ba8-7416-46c1-91e7-333c16442295
  modified: 2026-11-26T02:21:58.434Z
---

2026-11-25 08:1x 無人セッションで点検。根拠は ~/.claude/.nightly-health-last.json（07:10 時点）と各ログ。
- WindowSpawnWatch（ログオン時起動・結果 -196608）: 11/21 08:12 のログオン時に nightly-repo/tools/window-spawn-watch.ps1 がまだ無かった（同日 12:58 に配置）。11/25 08:17 に schtasks /run で再開し、pid と events.log の更新を確認済み。
- InternalAudit（267014=時間上限で強制終了）: 形跡照合155件に約1時間かかる。廃止済みの kim 宛 DM にも送ろうとして失敗。指示書は Downloads/codex-briefs/internal-audit-terminated-20261125.md。11/25 09:11 に auto-progress で 17:05 以降の自動再開を登録済み（Codex は 17:02 まで disabled、session 5dd05899、check=ブランチ fix/internal-audit-terminated の PR 存在）。再開時は gh pr list --head で先に着地確認。
- DeadlineWatch（267014）: [[project_kim_inbox_lock_bloat_recurrence]] の再発。第2段の修正待ち。
- 追記 11/25 10:2x（無人 2e449404）: 11/25 08:30 の DeadlineWatch 実行は exit 1 で、原因はロックではなく行 D-007 の処理エラー（「【ラハイナ】11/3以降のLINEでの進展」、期限 11/9、担当は伊藤）。この行は 11/24 07:44 JST から3回連続で失敗し、エラー本文は未取得。有力な原因は hasSentReply（deadline-watch.mjs 69〜80行）の Gmail 照会失敗。次は `node tools/deadline-watch.mjs --dry-run` で本文を取る。kim-inbox は約2,253件まで減った。CostImproveLoop の 07:20 実行も exit 1 で、51分かかった末の異常終了（nightly-bootstrap-2026-11-25.log）。エラー行は未特定。2件とも、直接のツール呼び出しが7回を超えた時点で lane-guard が Bash と PowerShell を全拒否し、本セッションでは中断（[[project_lane_guard_budget_misjudge]] の再発）。
- 追記 11/26 04:1x（無人）: 3件の修正は PR #2768 として 11/26 02:24 JST にマージ済み（CI 全緑）。InternalAudit の既存タスクは ExecutionTimeLimit=PT2H で再登録済み（schtasks /XML で確認、次回は 11/30 月曜 07:00）。残りは効果確認だけ。11/26 の 07時台より後に、DeadlineWatch（exit 0・warnings に D-007 404）と CostImproveLoop（ETIMEDOUT なし）の LastTaskResult=0 を schtasks で確認する。07:00 より前のセッションでは確認できないので目的に選ばない。
- 効果確認 11/26 11:1x（無人 19657e1a）: CostImproveLoop は 11/26 07:20 の実行で LastTaskResult=0（解決・完了）。DeadlineWatch は 11/26 08:30 も 267014（55分 kill）で未解決。続きは [[project_deadline_watch_55min_hang]] の指示書で Codex（11/27 0:00 以降）。このメモの確認作業は終了。
- PlaudToTldv（exit 1・403 が24件）: [[project_plaud_relay_v4]] の PR #1 承認待ち。
- kim-inbox への登録: ki-20261124231817-1895（info）。

**Why:** Codex(WSL) からは schtasks/PowerShell が vsock エラーで照会できなかったため、Windows 上のタスク状態は監督が Bash の schtasks.exe で照会した。
**How to apply:** kim-inbox --add info の本文に「承認待ち」と書くと ask に自動昇格する。お知らせなら --force-kind を付ける。--drop には --reason が必要。
