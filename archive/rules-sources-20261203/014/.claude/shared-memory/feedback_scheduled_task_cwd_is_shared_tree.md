---
name: feedback-scheduled-task-cwd-is-shared-tree
description: 定時タスクの WorkingDirectory と `spawnSync('git',…)` の cwd 省略が組み合わさると、無人ジョブが共有ワークツリーで git reset/clean を打つ(2026-09-07 07:22 実害の推定原因)
metadata:
  type: feedback
---

**事象(2026-09-07)**: 共有ツリー `Downloads/orgiast-claude-rules` の reflog に `07:22:21 reset: moving to HEAD`。同時刻に `OrgiastCostImproveLoop`(07:20)の旧版 auto-codex が「Batched Codex execution or tests failed! Discarding working tree changes...」→ `git reset --hard HEAD` + `git clean -fd` を実行していた。未コミット変更 77 ファイル分が 10 に減った。`git fsck --lost-found` で 77 オブジェクトが `.git/lost-found/other` に残る(staged だった分だけ復元可)。

**Why:** ①`register-cost-improve-task.ps1` は `-WorkingDirectory $repo`(登録を実行した場所)でタスクを登録する ②旧 cost-improve-loop の `runSpawnSync('git', [...], { encoding })` は **cwd を渡していない**ので process.cwd()=タスクの WorkingDirectory=共有ツリーで走った。実行本体は `~/.claude/nightly-repo` にあっても、git だけ別ツリーに当たる。

**How to apply:**
- 無人ジョブから git を呼ぶときは **必ず `cwd` を明示**し、共有ツリーのパスを cwd にしない(新版 #306 は一時 worktree で実行)。
- 定時タスクの登録は **恒久ディレクトリ(`~/orgiast-main`)から**行う。一時 worktree(scratchpad)から登録すると WorkingDirectory が消えて起動失敗(0x8007010B)にもなる。今回 `~/orgiast-main` から再登録した。
- 破壊系(reset/clean)を含むスクリプトを書かせたら、テストで「共有ツリーのパスに対して呼ばれない」ことを spawn モックで固定する(#306 で追加済み)。
関連: [[feedback-design-defaults-to-claude-doing-work]] [[project-cost-work-loop]]
