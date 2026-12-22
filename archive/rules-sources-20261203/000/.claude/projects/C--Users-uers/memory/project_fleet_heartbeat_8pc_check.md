---
name: project_fleet_heartbeat_8pc_check
description: 毎時ハートビート 11/26 再判定済み。6台は正常、000/999 が途中停止・015 未着。000 は古い index.lock が原因、修正は 11/27 0:00 以降 Codex
metadata:
  node_type: memory
  type: project
  originSessionId: ed3cdd4f-3af1-45bd-9ffb-25f3a8baa0ac
  modified: 2026-11-26T22:00:11.775Z
---

2026-11-26 10:10 JST 無人セッションで再判定（`git log origin/fleet-heartbeat -- stalled-sessions`）。
- 毎時:20 に届く: 004/008/011/014/018/019
- 途中で停止: 000（06:27 JST が最後）、999（06:20 JST が最後）。015 は一度も無い（015CAFE ビーコンは生存）
- 000 の原因確定: 07:23 に auto gc が rebase 中に走り pack 破損 → `~/.claude/fleet-heartbeat-repo/.git/index.lock`（0B, 08:19）が残り、以後毎時「index.lock File exists」。ローカルログ `~/gb-reports/stalled-sessions-hourly/heartbeat/000.log` の error 欄で読める。
- 修正指示書: `C:\Users\uers\gb-reports\hourly-1126-1007\brief-heartbeat-stale-lock.md`（gc.auto=0・10分超ロック回収・破損時 rename 再clone・失敗をビーコンに heartbeat-publish として出す）。11/26 は Codex 無人枠 8/8 で不可、deepseek 代替は 180s タイムアウト・変更0。kim-inbox info ki-20261126011701-a56c。

11/27 05:2x JST **PR #2852 作成（automerge）**。本体は停止前の Cursor が書いた差分を worktree `~/.claude/wt-heartbeat-lock` に移し、テスト1行（args.includes('push')）を安いレーンで修正。Windows 27/27 pass。残り: マージ確認（auto-progress 登録済み）→ 配布後に 000.log の error 欄が消えるか、fleet-status で 999/015 の heartbeat-publish を見る。古い残留 index.lock は新コードが10分超で自動回収する。

11/27 06:30 JST 確認: #2852 は 05:38 JST MERGED・配布済み（000.log に gc.auto=0 の実行が出る）。index.lock 停止は解消したが、000 は別原因 `refs/remotes/origin/fleet-heartbeat.lock`（04:46 残留）で「fetching ref … reference already exists」失敗が継続。回収対象に remote ref / packed-refs / shallow / ORIG_HEAD / FETCH_HEAD ロックを追加する **PR #2856**（automerge・Windows 29/29）を作成。ビーコンは 000 で heartbeat-publish を正しく報告。999 のビーコンはマージ前のまま、015 は 06:06 ビーコンに失敗表示なしだがブランチ未着＝原因未確認。残り: #2856 マージ後の次の :20 で 000.log の error 消失とブランチ到着、999/015 の fleet-status 失敗欄。

**Why:** 送信失敗は各PCのローカルログにしか残らず、他PC（999/015）の原因は外から切り分けられない。ロックは削除にあたるため無人では手で消していない。
**How to apply:** 11/27 0:00 以降に codex-do で指示書を実行 → Windows で `node --test tools/stalled-session-resume-hourly.test.mjs` → PR 着地。配布後に fleet-status の失敗欄で 999/015 の heartbeat-publish を見る。[[feedback_unattended_codex_budget_precheck]]
