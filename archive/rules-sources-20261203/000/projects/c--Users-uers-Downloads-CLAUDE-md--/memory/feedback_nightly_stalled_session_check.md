---
name: feedback-nightly-stalled-session-check
description: kim 指示(2026-09-20)「途中で止まっているセッションが多いので夜間に毎日進捗をチェック」→ tools/stalled-sessions.mjs を nightly-batch に組み込んだ。止まったセッションは放置せず夜間ジョブが拾う前提で引き継ぎを書く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 55818623-efd8-432a-9663-82b725e4397e
  modified: 2026-10-11T16:36:42.614Z
---

kim 指示（2026-09-20）: 「途中で止まっているセッションがたくさんあるので、夜間に毎日進捗をチェックするようにしてほしい」。

**Why:** Claude が「[STOP-OK] 残りは次セッションで」と止めたまま、誰も再開しないセッションが 14 日で 67 件検出された（dry-run 実測）。kim が手で「続けて」と打つのは最上位コスト。

**How to apply:**
- 夜間ジョブ `orgiast-claude-rules/tools/stalled-sessions.mjs`（`OrgiastNightlyBatch` 03:00 の nightly-batch.ps1 から実行）が transcript を走査し、`~/.claude/stalled-sessions.md`（上位15件・再開コマンド付き）、`next-actions.md` の TOP3、`next-session.md` 先頭の再開候補、kim への DM を生成する。
- セッションを途中で止めるときは、最後の assistant 発話に残作業を具体的に書く（この文面が棚卸しの抜粋になる）。`[TODO-NONE]` を書いたセッションは除外される。
- スケジュール順: auto-session(00:30) → nightly-batch(03:00) なので、棚卸し結果は翌日の auto-session が拾う（当日ではない）。
- 手動確認: `node tools/stalled-sessions.mjs --dry-run`。

## 2026-09-30 追記: PR・ブランチ側は `stale-work-watch.mjs` が担当（棲み分け）

`stalled-sessions.mjs` は**セッション**を見る。**PR・ブランチ・残TODO** は別ツール
`tools/stale-work-watch.mjs`（PR #600 で main 済み・同じ nightly-batch.ps1 から実行）が見る。
どちらか一方だけでは穴が残るので、停滞の話が来たら**両方を確認**すること。

作った理由: PR #375 が CLOSED 未マージのまま18日放置され誰も気づかなかった。
`open-work.md` は件数を数えるだけで経過日数を見ず、通知も無かった（締切・通知・自動前進が無い状態）。

挙動:
- 閾値（既定3日）超の PR / ブランチ / `next-session.md` の残TODO / セッションを収集
- **CI 全pass の自作PRだけ** `tools/pr-merge.mjs` 経由で自動マージ。CLOSED 未マージの再オープンはしない
- 通知は **actionable だけ**（mergeable / ci-failed / closed-unmerged / draft-stale / 残TODO）。
  在庫（セッション・ブランチ）は1行サマリに畳む。actionable 0件なら在庫が何件でも送らない
- `subagents/` 配下は親セッションの一時成果物なので除外（実測 479件→187件、出力 109KB→8KB）
- 全文は `~/.claude/stale-work.md`。手動確認は `node tools/stale-work-watch.mjs --dry --stale-days 3`

実測（2026-09-30 初回実行）: PR #516 を実際にマージ。#566/#567 は `mergeable=CONFLICTING` を
検出して merge-failed として通知、#546 は closed-unmerged として判断待ちに回した。

## 2026-10-12 追記: nightly-batch 出力を検証する TODO は 03:00 前に拾うと必ず空振りする

`OrgiastAutoSession` は 00:30 開始・07:30 締切（2026-10-12 実測。manifest `startedAt`=15:30Z）、
`OrgiastNightlyBatch` は毎日 03:00（WorkingDirectory=C:\Users\uers\.claude\nightly-repo、
Action=`nightly-bootstrap.ps1 -Target tools\nightly-batch.ps1`）。
検証対象のログは `~/.claude/logs/nightly-batch-YYYY-MM-DD.log` の「サマリ」行に出る。

「nightly-batch ログ（10/12 03 時台）で stalled-session-resume=ok を確認」という引き継ぎを
00:30〜03:00 に走る auto-session が拾うと、**対象ログがまだ存在せず必ず空振り**する
（2026-10-12 session-6 が実例: 01:33 時点で最新ログは 10-11、次回バッチは 03:01）。

**How to apply:** nightly-batch の出力を検証する TODO を書くときは
「**03:00 以降に実行されるセッションでのみ有効**」と一行添える。拾った側が 03:00 前なら
5分超ポーリングはせず、サマリに「検証は次セッション」と書いて残TODO先頭に再掲して終了する。

関連: [[feedback_split_sessions_per_task]] [[feedback_claim_the_objective_before_working]] [[project-aujust-proni-formal-name]] [[feedback_merge_via_pr_merge_tool]] [[feedback_nightly_batch_needs_return_path]]
