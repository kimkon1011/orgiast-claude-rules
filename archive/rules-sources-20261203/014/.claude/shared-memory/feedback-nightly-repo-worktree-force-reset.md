---
status: PROMOTE
count: 3
name: feedback-nightly-repo-worktree-force-reset
description: nightly-repo 直下で作業すると、セッション中に nightly converge / auto-rescue が HEAD を origin/main へ強制切替して未コミットの新規ファイルが消える。専用 git worktree を切って作業する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 27ab8016-63b9-43e3-958d-9a1d8a653adf
  modified: 2026-10-14T17:41:31.602Z
---

`[path]` を直接 worktree として使って実装すると、**セッション進行中に
ブランチが勝手に `origin/main`（detached HEAD）へ切り替わり、未コミットの新規ファイルが作業ツリーから消える**。

2026-10-15-11 の実測（`git reflog`）:
```
4351e19 HEAD@{0}: checkout: moving from auto/20261015-rescue-review-scan to origin/main   ← 強制切替で新規2ファイルが消えた
e6d4393 HEAD@{1}: commit: feat(rescue-review-scan): ...
4351e19 HEAD@{2}: checkout: moving from rescue/auto-session-20261015-023202 to auto/20261015-rescue-review-scan
28e5f47 HEAD@{3}: commit: auto-session-rescue-20261015-023202                              ← auto-rescue watcher が dirty を退避
```
この影響で `node --test tools/*.test.mjs` は、途中でファイルが消えて収集段で fail した
（＝テスト失敗に見えるが実体は「ファイルが無い」）。

**Why**: nightly 系ジョブ（converge / auto-rescue）は nightly-repo を「正本へ同期する場所」として扱うため、
人間や auto-session が同じ作業ツリーで編集している前提が無い。同じツリーで作業すると成果が消える。

**How to apply**:
- nightly-repo で実装するときは **必ず専用 worktree を切る**:
  `git -C C:[path] worktree add C:[path] <branch>`
  作業後は `git worktree remove --force` + `git worktree prune`。
- あるいは `git switch -c <branch>` しただけの状態を信用しない。**作業前後で `git rev-parse --abbrev-ref HEAD` を確認**し、
  detached HEAD になっていたら強制切替に巻き込まれている。
- commit 済み（＝git object に入った）内容は `e6d4393` のように生き残る。**消えるのは未コミット分だけ**なので、
  区切りごとに早めに commit する。
- `tools/rescue-review-scan.mjs`（rescue 枝の重複判定）はこの環境で作った。関連: [[feedback-codex-do-false-negative-non-git-dir]]