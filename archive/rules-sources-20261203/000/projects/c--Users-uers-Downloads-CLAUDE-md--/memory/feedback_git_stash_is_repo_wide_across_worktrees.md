---
name: feedback_git_stash_is_repo_wide_across_worktrees
description: git stash は worktree をまたいでリポジトリ共通のスタックを操作する。pop は他セッションの stash を自分のツリーに展開しうる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 903fac2e-454b-49cf-900a-2b3db3fbd96c
  modified: 2026-08-31T09:31:06.547Z
---

複数の worktree を持つリポジトリで **`git stash` / `git stash pop` を使わない**。stash スタックは `refs/stash` で**リポジトリ全体に1本しかなく**、worktree 間・セッション間で共有される。`git stash pop` は「自分が直前に積んだもの」ではなく **`stash@{0}`（＝誰が積んだか分からない先頭）** を自分のツリーへ展開する。

**2026-08-31 の実例:** 新規 worktree で「自分の変更を一時退避して素の main でテストする」ために `git stash -u -q` → テスト → `git stash pop -q` を回した。ところが自分の stash は作られておらず、pop が **11日前(2026-08-20)の別セッションの `close-wip` stash** を適用し、`tools/onboarding-sync.mjs` / `.ps1` に `UU`（未マージ競合）を作った。自分が触っていないファイルが競合状態になって初めて気付いた。幸い pop は「could not restore untracked files / The stash entry is kept」で中断しており stash 本体は無傷（275行の diff を保持）、競合ファイルを `git checkout --force HEAD -- <path>` で main 版に戻して収束した。

**Why:** worktree は `.git` を共有するので stash も共有される。`git status` が「自分の6ファイルだけ」を見せていても、stash スタックには他セッションの積み残しが並んでいる（このリポには実測6本あった）。`-q` を付けていると stash 作成の失敗が見えないため、pop が別物を掴んだことに気付けない。

**How to apply:**
- 「素の状態でテストしたい」時は stash ではなく **別の worktree を新しく切る**（`git worktree add -b <branch> <path> origin/main`）。汚れたツリーを綺麗にしようとするより、綺麗なツリーを1つ作る方が安全で速い。
- どうしても退避が必要なら stash ではなく **一時ブランチにコミット**する（`git switch -c tmp/xxx && git commit`）。自分のものだと確実に分かる。
- pop する前に必ず `git stash list` と `git log -g --format='%gd %ad %gs' --date=iso refs/stash` で**日付と件名**を見る。自分が今作ったもの以外なら触らない。
- 他セッションの stash は**絶対に drop しない**（[[feedback_concurrent_sessions_share_worktree]] と同じ理由。積んだ本人だけが中身を知っている）。
- 競合が出たら、**自分が触っていないファイルは `git checkout --force HEAD -- <path>` で HEAD に戻す**。マージしようとしない。

関連 [[feedback_concurrent_sessions_share_worktree]] [[feedback_sync_reports_success_while_frozen]]
