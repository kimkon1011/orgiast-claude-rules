---
name: feedback_verify_nightly_repo_head_after_merge
description: マージしても配布先 ~/.claude/nightly-repo が古いまま止まることがある。デプロイ検証では nightly-repo の HEAD を必ず read-back し、rescue ブランチ量産・index.lock 残留を疑う（2026-10-20 実測）
metadata:
  node_type: memory
  type: feedback
  originSessionId: dde54fd7-3eb6-4e40-b635-618869fc0092
  modified: 2026-10-20T12:19:10.943Z
---

kim-PC の定期タスク（auto-progress-watch / fleet-chase / discord-autoreply など）は `~/.claude/nightly-repo` から実行される。main にマージしても、この checkout が更新されなければ修正は効かない。

**Why（2026-10-20 実測）:** PR #921 をマージ後、nightly-repo は今朝 10:08 の #870 時点で止まっていた。原因は 2 つ。
1. 未追跡の `.work/` が「汚れ」と判定され、rescue-policy が `rescue/auto-session-*` ブランチを 573 本作り続け、同期が毎回 skip されていた（`.work-*/` は除外済みで `.work/` だけ漏れ。#815 `.stall-sweeper/`、#857 `.fleet-ig-post` と同型）→ PR #922 で除外。
2. 14:32 から 0 バイトの `.git/index.lock` が残り、以後の git 操作が全部失敗していた（git プロセスは無し）。
また、毎時の `sync-orgiast-main.ps1` は既定で `~/orgiast-main` を更新するもので、nightly-repo の更新は 03:00 の nightly-bootstrap だけ。

**How to apply:**
- マージ後の deploy-verify に `git -C ~/.claude/nightly-repo rev-parse --short HEAD` と `grep` で新コードの存在確認を必ず入れる。
- ずれていたら: `git branch --list 'rescue/*' | wc -l` と `.git/index.lock` の有無・時刻を見る。lock が古く git プロセスが無ければ除去して `git checkout --detach --no-overwrite-ignore origin/main`。
- 新しい作業ディレクトリ名（`.xxx/`）を作るツールを足したら、`WORK_DIRECTORY_EXCLUDES` と `.gitignore` に同時に足す。
関連 [[feedback_kim_notice_must_carry_next_action]]
