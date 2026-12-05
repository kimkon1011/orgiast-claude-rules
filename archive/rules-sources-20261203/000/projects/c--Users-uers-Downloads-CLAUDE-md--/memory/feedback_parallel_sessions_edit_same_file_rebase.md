---
name: feedback-parallel-sessions-edit-same-file-rebase
description: 委譲中に別セッションが同じファイルを main へマージすることがある。着手時のPR確認は賞味期限が短く、push前に必ず fetch して rebase する
metadata:
  node_type: memory
  type: feedback
  originSessionId: e10da475-b3a0-4944-ab90-170107ff4f28
  modified: 2026-08-31
---

**着手前の `gh pr list` は「その瞬間」しか保証しない。委譲が走っている20分の間に main が動く**（2026-08-31 実測）。

`tools/next-session-launch.mjs` の改修を Codex に委譲した。着手時点の main の先頭は #165 で、
同ファイルの open PR は無かった。Codex が返ってきた時点で main には **#187 と #190 が入っており、
どちらも同じファイルを触っていた**（別セッションが並行で「自動起動したタブを見失う」問題を直していた）。
古い main 起点のブランチをそのまま PR にしたので **CI が1本も起動せず**、
`gh pr view --json mergeable` は `UNKNOWN` を返し続けた（＝競合していて判定不能）。

**Why:** 委譲は数十分かかる。その間に他セッションが同じファイルへ入る余地がある。
「着手前に確認した」は push 時点の正しさを何も保証しない。
CI が動かない・`mergeable: UNKNOWN` は**壊れている合図ではなく「ベースが古い」合図**。

**How to apply:**
- **push の直前に `git fetch origin main` して rebase する**（着手前の確認だけで済ませない）。
- PR を作って CI が**1本も**走らない時は、まず `gh run list --limit 5` でリポ全体の直近 run を見る。
  他ブランチでは走っているなら自分のベースが古い。
- rebase 後は**必ずテストを再実行**する。今回は main 側で既定経路が vscode に変わっていたため、
  `launchNextSession([], io)` で terminal 経路を期待していたテスト3件が落ちた
  （`--target terminal` の明示で解消）。**衝突マーカーを消せた＝正しい、ではない**。
- 共有ツリー `~/orgiast-claude-rules` は他セッションの dirty ブランチなので、作業は `%TEMP%` へ fresh clone。
  shallow clone だと `git push -u` が remote-tracking を作れず `gh pr create` が `--head` 必須になる。

関連: [[feedback_check_open_prs_before_starting_work]] [[feedback_concurrent_sessions_share_worktree]]
[[feedback_claim_the_objective_before_working]] [[feedback_review_full_diff_of_codex_changes]]
