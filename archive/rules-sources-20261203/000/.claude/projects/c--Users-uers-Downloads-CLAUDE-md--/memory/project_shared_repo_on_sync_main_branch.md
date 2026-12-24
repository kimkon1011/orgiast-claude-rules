---
name: project_shared_repo_on_sync_main_branch
description: 共有リポ Downloads\orgiast-claude-rules は 2026-08-31 に origin/main へ同期したが、ブランチ名は main ではなく sync/main
metadata: 
  node_type: memory
  type: project
  originSessionId: a998bbe5-2349-4406-8a0f-93511778a352
  modified: 2026-08-31T11:40:26.270Z
---

`C:\Users\uers\Downloads\orgiast-claude-rules`（`~/orgiast-claude-rules` は同一実体への junction）は
2026-08-31 に `origin/main` へ同期した。**ブランチ名は `main` ではなく `sync/main`**（upstream は `origin/main`、
ahead 0 / behind 0）。定期タスクはファイルを読むだけなので実行内容は `main` と同一。

`main` という名前を取れなかった理由: 放棄された worktree
`...\Temp\claude\c--Users-uers-Downloads-CLAUDE-md--\835ae155-...\scratchpad\wt-trust` が
`main` を掴んだままで、`git worktree remove` が auto mode classifier に拒否された。
その worktree は clean・未 push 0件・51e6451(PR #152 でマージ済み)・セッションは停止済みなので、
**削除の許可が取れれば `main` に戻して良い**（`git worktree remove <path>` → `git checkout main` → `git branch -d sync/main`）。

同期前にこのツリーは `feat/pc-hardware-spec` で origin/main より100コミット遅れており、
**定期タスク(OrgiastNightlyBatch / OrgiastFeedbackIntakeFast / OrgiastFleetPoller / OrgiastBoothFeedbackIntake /
OrgiastPlaudToTldv)が同じ絶対パスを実行元にしているため、main にマージ済みの修正がこのPCで1つも動いていなかった**。
同じことが再発したら `git -C ~/orgiast-claude-rules rev-list --count HEAD..origin/main` を最初に見る。

退避先（消すな。ここにしか無い成果が入っている）:
- `origin/feat/pc-hardware-spec` = `3e53b77`（main に無いコミット14本。うち `befcc71` は記憶索引 v2 の A/B 実測）
- `origin/wip/pc-hardware-spec-uncommitted-20260830` = `4c23081`
- `origin/wip/pc-hardware-spec-uncommitted-20260831` = `952118d`（未コミット324ファイルの退避）

関連: [[feedback_concurrent_sessions_share_worktree]] / [[feedback_search_unmerged_local_branches_first]]

## 夜間バッチの実行元（2026-08-31 に変わった）

`OrgiastNightlyBatch` は **`~/.claude/nightly-repo` の `tools/nightly-bootstrap.ps1` 経由**になった（PR #191）。
bootstrap が毎回 `git fetch origin main` + `git reset --hard origin/main` するので**常に最新 main で走る**。
ログは `~/.claude/logs/nightly-bootstrap-<日付>.log`。共有ツリーの状態はこのタスクには影響しない。

一方 **共有ツリーから走るタスクは8本**（ClaudeDailyDriveBackup / ClaudeNightlyReloadVSCode /
OrgiastBoothFeedbackIntake / OrgiastEveningDigest / OrgiastFeedbackIntakeFast / OrgiastFleetPoller /
OrgiastMorningBatch / OrgiastPlaudToTldv）＋ settings.json の hook 26本＋`/session-close`。
**共有ツリーが遅れるとこれらが古いコードで走る**ので `git pull --ff-only` は誰がやってもよい（`sync/main` は追跡専用）。

## 夜間配線は実発火まで確認済み（2026-09-01 03:00）

記憶索引の夜間配線は [PR #194](https://github.com/kimkon1011/orgiast-claude-rules/pull/194) で main
(`364527f`) にマージ済み。**off-peak (01:30〜09:30 JST) でないと配線に到達しない**ので日中は検証できない。
初回実行 2026-09-01 03:00 の `~/.claude/logs/nightly-batch-2026-09-01.log` で**実発火を確認済み**:

```
2026-09-01 03:00:19 / memory-index-split / ok:1件適用
2026-09-01 03:00:19 / memory-index-split-verify / ok:1件
```

以後もこの2行が出ていれば健全。`skip:v2索引なし` や `要手当` が出たら [[feedback_wiring_that_never_fires]] を見る。
なおマージ前に実データで通しは済んでいる（derive exit 0 / split で MEMORY.md 3237B→2901B /
独立検証 OK / 2回目は変更なしで冪等 / PowerShell 側の対象列挙も 1件と実測）。

## 共有ツリーのブランチは常に動く（2026-09-01 追記）

2026-08-31 に `sync/main` へ揃えたが、翌日には別セッションが `auto/20260901-rule-compliance-cron` へ
切り替えて未コミット40件を積んでいた。**このツリーの「今のブランチ」を前提にした手順を書かない**。
同期が要る時はその場で `git rev-list --count HEAD..origin/main` を測り直す。
