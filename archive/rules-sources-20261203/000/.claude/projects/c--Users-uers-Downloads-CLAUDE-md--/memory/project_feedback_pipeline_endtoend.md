---
name: project-feedback-pipeline-endtoend
description: フォーム報告→Issue→自動PR→依頼主への進捗DM→滞留督促の全体像。2026-09-28 に穴を塞いで完成した
metadata:
  node_type: memory
  type: project
  originSessionId: 80a18137-7450-493e-b44e-82b8bd8eddd6
  modified: 2026-09-27T21:36:15.409Z
---

アプリのフォーム報告が依頼主に報告されるまでの経路（2026-09-28 時点。すべて `orgiast-main/tools/` と毎晩 03:00 の `nightly-batch.ps1`）:

1. `feedback-to-issues.mjs` … 報告 → GitHub Issue + `~/.claude/feedback-issue-ledger.json` に submitter 記録。Issue 本文末尾に機械可読マーカーを埋める
2. `auto-session.mjs` … feedback ラベルの Issue を拾って自動 PR。PR を作れなければ `in-progress` ラベルを付けずに終える＝次回また拾う
3. `feedback-replies.mjs` … kim の Discord DM 返信 → Issue コメント
4. `feedback-done-notify.mjs` … Issue CLOSED → 依頼主へ完了 DM
5. `feedback-progress-notify.mjs` … 中間報告。`answered` / `pr_open` / `pr_blocked` / `stalled` の**状態変化時**に依頼主へ DM。台帳 `~/.claude/feedback-progress-ledger.json`
6. 同ファイルの**滞留督促**（PR #589）… 同一状態のまま 3日 / 7日 / 以後14日ごとに再送。**宛先は常に kim が基本**（待たせている側を突く）で、依頼主は7日目以降のみ追加。1実行20通上限、超過は kim へ集約1通

塞いだ穴（2026-09-24〜28）: ①`feedback-done-notify` がどのスケジュールにも未配線だった ②中間報告の経路が存在せず CLOSED 時しか通知しなかった ③台帳に submitter が1件しか無く通知対象から漏れていた ④同一状態が続くと永久に沈黙した

**残る限界（誇張せず記録）:**
- 依頼主を復元できたのは実データ6件中1件。元シート API が全14行中3行しか返さず、古い Issue は復元不能。不明分は元シート URL 付きで kim へエスカレーション（推測で別人に送らない設計）
- `feedback-nag.mjs`（毎日 09:00・kim 宛）は**元シートの status 列しか見ず**、GitHub の Issue 状態は見ていない。滞留督促とは別系統

関連: [[feedback-green-tests-are-not-working-code]] [[reference-orgiast-main-hourly-sync]]
