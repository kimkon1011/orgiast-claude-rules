---
name: project_deadline_watch_55min_hang
description: "DeadlineWatch: ハングは解決。11/28 は kim-inbox 一括登録がロック待ち0.3秒で全件失敗→17:09 JST 以降に指示書 deadline-watch-inbox-batch-lock-wait.md を codex-do で再実行（未着手）"
metadata:
  node_type: memory
  type: project
  originSessionId: 803b18b7-9dbf-48cc-abb7-7038fee6d14e
  modified: 2026-11-28T14:23:27.578Z
---

2026-11-26 03:25 に PR #2772（9050dde5、11/26 03:24 JST マージ）反映後に手動再実行。OrgiastCostImproveLoop は LastTaskResult=0、OrgiastDeadlineWatch は 267014（ExecutionTimeLimit 55分で kill）。

- `node tools/deadline-watch.mjs --dry-run` は数分で exit 0。dry-run は withLedgerLock と kim-inbox 通知を通らないので、止まるのは本番経路（kim-inbox.mjs exec か Sheets 書込み）。
- kim-inbox の info-aggregation.lock が 04:32 にも stale 化（[[project_kim_inbox_lock_bloat_recurrence]] の再発疑い）。
- ~/.claude/deadline-watch/.lock（03:25:42）は kill されたプロセスの残骸。削除許可なしのため残置。

- 11/26 05:10 無人セッションで指示書 `Downloads/codex-briefs/deadline-watch-prod-hang.md`（個別timeout・段階ログ・45分ウォッチドッグ・stale ロック奪取・PR作成）を作成し codex-do 起動 → exit 75 unattended_budget（11/27 0:00 以降）。0:00 以降に同じ指示書で再実行するだけでよい。

- 11/26 11:1x 確認: 定時 08:30 の実行も 267014（2日連続）。CostImproveLoop は 07:20 で 0。修正はまだ入っていない＝次の無人セッションの最優先候補。

- 11/27 03:xx 無人: #2839（11/27 02:01 JST マージ）で 02:21 実行は39分で完走。ただし kim-inbox を1実行206回（add185/close21）別プロセス起動し、混雑時1回55秒で45分ウォッチドッグに迫る。根本修正 PR #2846（kim-inbox --batch-file で100件一括、受信箱に無い完了行へ close しない）を作成、Windows 147/147。並行セッションの PR #2847（より広い同目的）と重複と判明し、auto-merge は外してコメント済み（OPEN のまま）。#2847 が本命・kim 承認待ち（ki-20261126184918-e1c5）。#2847 マージ後に #2846 を閉じるか判断。教訓: 03時の同時起動3セッションは session-claims を通っても同じ memory 項目を拾う→着手直前に gh pr list --search で同主題PRを再確認する。作業ツリー wt-deadline-inbox-batch は削除許可待ち。

- 11/27 02:01 PR #2839（個別timeout・段階ログ・45分watchdog）マージでハング解消。ただし35分で135件と遅い。
- 11/27 03:5x 無人: 処理時間短縮を Codex 実装 → PR #2847（Sheets一括書込・kim-inbox一括・Calendar無変更スキップ）。Windows 新規12/12 pass、既存の「車検の実inbox経路」1件は main でも失敗する別不具合。PR は enable-auto-merge workflow が自動で automerge を付けるので、無人（本番反映禁止）では `gh pr merge --disable-auto` で外した。マージ承認 ask ki-20261126184918-e1c5。マージ後に本番実行で15分以内・LastTaskResult=0 を確認する。
- 11/27 03:12 手動 schtasks /run（#2839 反映後）: 44分で heartbeat まで完走、LastTaskResult=1。exit 1 の原因は kim-inbox add 8件（D-057〜060, D-162, S-MWREAVBR8B, S-MWRJDKLX09, S-MWRL6GIK07）が「kim-inbox: 台帳が使用中です」で失敗したこと（ハングではない）。#2847 マージで解消見込み。nightly-repo の更新は 03:00 OrgiastNightlyBatch（02:05 SyncMainTree は別ツリー）。
- dry-run は Bash から実行すると「鍵なし席」でスキップされ検証にならない（isKimOperated=false）。

- 11/27 無人: PR #2839(watchdog)→#2845(Sheets/inbox一括, 03:57 JST)→#2850(inbox全件再走査解消・lock残留解消, 04:40 JST) 全マージ。本番 04:44 実行は約3.5分で完走・inbox batch 3秒。ただし LastTaskResult=1。ログ上のエラーは Gmail GET 404 のみ（D-007 根拠スレッド404＝codex-briefs/deadline-watch-autoclose-404.md の件）。ハングとタイムアウトは解決、残りは 404 を exit 1 にしている経路の特定だけ。nightly-repo に内容同一の rescue コミット 01a285c6 が残る（無害）。

- 11/28 14:3x 無人: 404 は PR #2759（11/26 マージ）で警告化済み。それでも 11/28 08:30 は完走4分・結果1。真因は kim-inbox.mjs `batchDeadlineOps` がロック待ち0（3回・計0.3秒）で諦め、全件「台帳が使用中」→ 期限通知が kim-inbox に1件も入らない。info-aggregation.lock は他プロセスが数分おきに取得（stale 痕跡 70件超）。修正指示書 Downloads/codex-briefs/deadline-watch-inbox-batch-lock-wait.md（最大60秒待ち）を codex-do へ。

- 11/28 16:4x〜17:40 無人: main 未修正・同主題PRなしを確認。作業ツリー ~/.claude/wt-deadline-inbox-lock-wait（fix/deadline-inbox-batch-lock-wait）作成、指示書 v2（PR作成は監督）で codex-do → 17:09 明けも codex_cooldown が 22:11 まで延長・代替全滅で差分0。22:12 以降に v2 で再実行（next-session.md 残TODO 1）。

- 11/28 18:4x 無人: 同主題PRなし再確認→ v2 で codex-do → 全レーン失敗・差分0（exit 3）。deepseek=同一ツール呼出ループ停止、cheap-code:deepseek/glm=claude-code の unrecognized_model で無出力、openrouter qwen=60秒無出力。lane-watch では codex quota_wait が 12/2 05:27 まで。lane-repair-log 記録済み。→ 22:12 以降に codex cooldown が明けていれば v2 で再実行、明けなければ 12/2 05:27 以降。cheap-code の unrecognized_model（OpenRouter/GLM の model 名を Claude Code SDK が拒否）は代替レーン自体の故障なので別途修復要。

- 11/28 23:1x 無人: 旧作業ツリーは 17:17 の残骸 index.lock で使えない（削除許可待ち）→ 新しい作業ツリー ~/.claude/wt-deadline-inbox-lock-wait2（fix/deadline-inbox-batch-lock-wait-2、main 904e9dda）で v2 を codex-do → 再び全レーン失敗・差分0（glm=unrecognized_model、qwen=60秒無出力、codex=無人枠8/8で0:00回復）。auto-progress --start-when で 11/29 0:10 以降の再委譲を登録済み。

**Why:** 期限通知（車検・契約・支払）が止まると実害が出る。
**How to apply:** 次の無人セッションで codex-do に「通知 exec と Sheets 呼び出しに個別 timeout とログ」を入れさせ、schtasks //run 後の LastTaskResult=0 を読み戻すまで完了扱いしない。無人セッションでは lane-guard により直接ツール7回目前後で Bash/PowerShell が止まるので、照会はターンの最初にまとめる（[[project_lane_guard_budget_misjudge]]）。
