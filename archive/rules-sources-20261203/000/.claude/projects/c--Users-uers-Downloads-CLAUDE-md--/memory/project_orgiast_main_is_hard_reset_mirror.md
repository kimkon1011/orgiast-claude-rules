---
name: project_orgiast_main_is_hard_reset_mirror
description: ~/orgiast-main は origin/main を毎時 hard-reset するミラー（直接編集は消える）。~/orgiast-claude-rules は Downloads の古い dev ツリーへのジャンクション（sync-main、main より数十コミット遅れ）。修正は main ベースの worktree→PR で
metadata: 
  node_type: memory
  type: project
  originSessionId: 1cb0ce91-a933-4115-ae0a-526f530b0ba3
  modified: 2026-09-11T01:00:33.311Z
---

2026-09-11 実測（このPC）:
- `C:\Users\uers\orgiast-main` は git worktree（`.git` はファイル）。Windows タスク `OrgiastSyncMainTree` が毎時 `C:\Users\uers\.claude\tools\sync-orgiast-main.ps1` で `git fetch origin main && git reset --hard origin/main && git clean -fd`。**直接編集しても 1 時間以内に消える**。settings.json の hook の多くはここを呼ぶ。
- `C:\Users\uers\orgiast-claude-rules` は `C:\Users\uers\Downloads\orgiast-claude-rules` へのジャンクション。branch `sync-main`、origin/main より 67 コミット遅れ・未コミット変更 100 ファイル超の古い dev ツリー。ここで Codex に実装させても本番（ミラー）には届かない。
- `cost-loop.mjs` の candidates は `~/orgiast-claude-rules/tools` を先に探すので、batch-run だけは古い dev ツリー側が実行される（両方に同じ修正を入れる必要がある）。

**Why**: Codex への `--cwd` を古いツリーにして実装 → 「同じ差分を main の worktree へ移植」という二度手間が発生した。

**How to apply**: リポジトリ修正は最初から `git worktree add <scratch> origin/main -b fix/...` を切り、Codex の `--cwd` はその worktree にする（git repo なので Codex の trusted 判定も通る）。反映は PR → merge → 次回 SyncMainTree（毎時 05 分）。
