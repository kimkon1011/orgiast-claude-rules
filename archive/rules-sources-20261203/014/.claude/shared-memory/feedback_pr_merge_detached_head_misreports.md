---
name: feedback_pr_merge_detached_head_misreports
description: "tools/pr-merge.mjs を detached HEAD のツリー(orgiast-main)で実行すると、gh pr merge は成功しているのに --delete-branch が 'could not determine current branch' で落ちて exit 1 を返す。マージの成否は必ず gh pr view の state で read-back する(2026-10-01, PR #599)"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 789f1315-f962-43b8-a844-c2441bd509a0
  modified: 2026-10-03T02:11:26.208Z
  count: 2
---

# pr-merge.mjs は detached HEAD だと「マージ成功」を失敗と誤報告する

**事象（2026-10-01, PR #599）**: `node tools/pr-merge.mjs 599 --repo C:\Users\uers\orgiast-main` を実行 →
`pr-merge: Command failed: gh pr merge 599 --squash --delete-branch --match-head-commit 0b28c5a… / could not determine current branch: failed to run git: not on any branch` で exit 1。
しかし直後に `gh pr view 599 --json state,mergedAt` を叩くと **state=MERGED / mergedAt=2026-09-30T18:43:32Z**。つまりマージ自体はその呼び出しで成立しており、失敗したのは `--delete-branch` のローカルブランチ解決だけ。exit 1 だけを見て「失敗」と判断すると、再試行して二重マージを試みたり「kim がマージしてください」と誤って手渡したりする。

**Why**: `orgiast-main` は毎時タスク `OrgiastSyncMainTree`（`~/.claude/tools/sync-orgiast-main.ps1`）が `origin/main` へ detach 追従させる常設ツリーで、常に detached HEAD。`pr-merge.mjs` は cwd（または `--repo`）で git のカレントブランチを要求する `gh pr merge --delete-branch` を使うため、このツリーでは必ず落ちる。CLAUDE.md が定める「マージは pr-merge.mjs」経路が、まさに hook の実体ツリーでは機能しない。

**How to apply:**
- マージ実行は **ブランチ上にある clone**（例 `C:\Users\uers\Downloads\orgiast-claude-rules`、`main` 上）を `--repo` に指定する。detached な `orgiast-main` を渡さない。
- `pr-merge.mjs` が例外を返しても、**必ず `gh pr view <n> --json state,mergedAt,mergeCommit` で read-back** してから成否を判断する。「exit 1 = 未マージ」と短絡しない。
- 恒久対策（未実施・次アクション候補）: detached HEAD のときは `--delete-branch` を付けない、または `gh pr merge` の例外時にも状態を再取得して MERGED なら成功扱いにする。

**実効性の確認先（[[feedback_merge_done_means_runtime_updated]] の具体パス）**: 夜間ジョブの実行ツリーは `C:\Users\uers\.claude\nightly-repo`。`nightly-bootstrap.ps1` が毎ジョブ起動時に fetch+reset し、`~/.claude/logs/nightly-bootstrap-<date>.log` に `リポ同期 / ok:origin/main <sha>` を残す。この sha が当該マージコミットと一致していれば「本番で効いている」と言い切れる（PR #599 は 03:43 のマージ直後、03:44 以降の全夜間ジョブで f129e45 を記録）。`orgiast-main` 側は hook 用で、追従は最大1時間遅れる。

## 追記 2026-10-03: detached でなくても落ちる——`main` を他の worktree が占有していても同じ

PR #628 / #615 の両方で `pr-merge.mjs` が exit 1。メッセージは今度は
`fatal: 'main' is already used by worktree at 'C:/Users/uers/wt/freee-query-tool'`。
**どちらも GitHub 側の squash マージは成立済み**（`gh pr view` で MERGED / mergeCommit あり）。

つまり失敗するのは「detached HEAD の時」ではなく、より広く
**`gh pr merge --delete-branch` が最後にローカル `main` へ切り替えられない時すべて**。
worktree を多数抱えたこのPCでは、誰かが `main` を持っていれば常に起きる（`git worktree list` で 40件超あり、
`C:/Users/uers/wt/freee-query-tool` が `main` ベースのブランチで常駐）。

**How to apply（上の節に追加）:**
- exit 1 のメッセージが `could not determine current branch` でも `already used by worktree` でも、
  **判定は `gh pr view <n> --json state,mergedAt,mergeCommit` の read-back 一本**にする。
- `--repo` に「`main` 上の clone」を渡す回避策は、**その main が他 worktree に取られていると成立しない**。
  専用 worktree（`git worktree add <scratchpad>/wt-x origin/main`）を `--repo` に渡すのが確実。
- 恒久対策（未実施・次アクション候補のまま）: `mergePr` のマージ後 read-back が MERGED なら、
  `gh pr merge` の例外は警告1行にして exit 0 を返す。現状は read-back に到達する前に throw している
  （`tools/pr-merge.mjs` の `gh(['pr','merge',...])` 行）。

関連: [[feedback_merge_done_means_runtime_updated]] [[feedback-merge-via-pr-merge-tool]] [[feedback_automerge_unsafe_paths_block_workflow_prs]] [[feedback_concurrent_sessions_share_worktree]]
