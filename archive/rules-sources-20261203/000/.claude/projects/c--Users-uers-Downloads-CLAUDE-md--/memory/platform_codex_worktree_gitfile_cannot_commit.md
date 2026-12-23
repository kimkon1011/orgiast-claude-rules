---
name: platform_codex_worktree_gitfile_cannot_commit
description: git worktree を codex-do の --cwd に渡すと、.git がファイル（gitdir→本体 .git/worktrees/）でサンドボックス外のため Codex はコミットできず bundle を残す。監督が git add/commit する
metadata:
  node_type: memory
  type: platform
  originSessionId: 357315a5-b250-4b44-a415-95fcd8efa082
  modified: 2026-10-14T12:57:12.451Z
  count: 2
---

`git worktree add` で作った作業ツリーを `codex-do.mjs --cwd` に渡すと、Codex の sandbox は workdir 配下しか書けないため、`.git`（ファイル。実体は `nightly-repo/.git/worktrees/<name>`）への書込が拒否されコミットできない。Codex は変更を作業ツリーに残し、`scratch/<task>/*.bundle` を作って「監督が取り込め」と返す（2026-10-14 fleet-mail v2 Task A 実測）。

**Why:** 共有ツリー（hook が参照中の nightly-repo）を --cwd に渡さない規則（feedback_codex_cooldown_dead_end）と worktree の構造が衝突する。

**How to apply:** worktree 委譲は「Codex はコミットしない／監督が `git -C <wt> add <dirs>` → `commit -F <msgfile>`」を前提に指示書へ書く。`scratch/` はコミットに含めない（`git add gas tools docs` のように dir 指定）。完全に Codex にコミットまで任せたいなら `git clone` した通常リポ（.git がディレクトリ）を --cwd にする。
