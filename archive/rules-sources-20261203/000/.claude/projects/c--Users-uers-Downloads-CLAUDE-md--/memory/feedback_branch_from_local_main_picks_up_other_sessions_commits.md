---
name: feedback-branch-from-local-main-picks-up-other-sessions-commits
description: "auto-session-tree で `git checkout -b auto/... main` すると、ローカル main が origin/main より先行している分（他セッションの未 push コミット）を丸ごと巻き込む。PR 直前に `git log --oneline origin/main..HEAD` で確認し、`git rebase --onto origin/main <自分の親>` で自分の分だけ載せ直す"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 45266e22-1e5c-47d9-8a49-f8ff4431ce79
  modified: 2026-10-11T16:20:10.435Z
---

2026-10-12 実測: `C:\Users\uers\.claude\auto-session-tree` で `git checkout -b auto/20261012-qwen-shell-y main` してから
1 コミットしたところ、ブランチは **6 コミット**（他セッションが `wt/freee-query-tool` の `main` に積んだ未 push の 5 件）を
抱えていた。そのまま push すると他セッションの未検証コミットが自分の PR に混入し、
`gh pr merge` は `mergeable=CONFLICTING`（相手側が origin/main に add/add で衝突）で止まる。

**Why:** 全 worktree が同じ git dir を共有しているので、ローカルの `main` ref は他セッションが直接コミットした
分だけ先行しうる。「main から切った」= 「origin/main から切った」ではない。
[[feedback-concurrent-sessions-share-worktree]] の別症状。

**How to apply:**
- ブランチを切った直後と PR 作成直前に必ず `git -C <tree> log --oneline origin/main..HEAD` を見る。
  自分のコミット数より多ければ混入している。
- 直し方: `git rebase --onto origin/main <自分のコミットの親>`（`--onto origin/main <origin/main..HEAD の最古の親>` では
  巻き込んだ分も replay されて同じ衝突が再発する。境界は「自分の親」を指定する）。
  その後 `git push --force-with-lease`。他セッションのコミットはローカル `main` ref に残るので失われない。
- `git rebase --abort` で元に戻せるので、衝突したらまず abort して原因を確認する。
- 恒久策の候補（未実施）: `git checkout -b ... origin/main` を規約にして `main` を経由しない。
