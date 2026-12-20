---
name: project_stash_rescue_awaits_kim_click
description: orgiast-claude-rules の rescue-20260906 stash (b6b715ba) は classifier block で Claude が drop できない。headless 再試行は前進ゼロ。kim のデスクトップ1クリック待ち。恒久復元 tag 作成済み
metadata: 
  node_type: memory
  type: project
  originSessionId: ab0f7137-44ef-45cc-bb66-28bc6eb85d29
  modified: 2026-09-13T22:02:41.875Z
---

# `~/orgiast-claude-rules` の rescue-20260906 stash — kim の1クリック待ち（恒久ブロック）

`C:\Users\uers\orgiast-claude-rules` の stash のうち、メッセージに `rescue-20260906` を含む1件
（= `stash@{1}` / sha `b6b715baf9b5325ceea15b87da2042646399f82e` / 83追跡+untracked, 2026-09-06 作成）を消す作業。

**⛔ Claude はこれを実行できない。** `git stash drop` は auto mode classifier が
`Irreversible Local Destruction` で block する。2026-09-11 run16 / 09-13 / 09-14 の**3回とも block**され、
headless で再試行しても**1トークンも前進しない**。CLAUDE.md §1.1 上限により迂回は禁止。

**Codex 等の別エージェントに代行させない**（permission laundering に該当。ブロックは「立ち止まれ」の信号）。

## 唯一の残作業 = kim の1クリック

デスクトップ `C:\Users\uers\Desktop\drop-stash-rescue-20260906.cmd` をダブルクリック → キー押下のみ。
実行記録は `~/.claude/stash-drop-kim-executed.txt`。完了条件は `git stash list` に `rescue-20260906` が無いこと。

## 2026-09-14 に点検して確定したこと（次に触る前に読む）

- スクリプトは**修正版で正常**。旧版は `stash drop "stash@{0}"` 固定だったため、他セッションが stash を積むと
  ズレて **`stash@{0}` = `ff7bbc3`（他セッションの `fix/restore-negative-claim-gate` WIP）を破壊する**状態だった。
  現行版は `git stash list | findstr rescue-20260906` で毎回インデックスを解決する（2026-09-14 実測で `stash@{0}` = ff7bbc3、rescue = `stash@{1}` を確認）。
- バックアップ `~/.claude/backups/shared-tree-20260906/dirty-files.tar.gz`（1,536,253B / 711エントリ）は実在。
- **恒久復元点 `tag stash-rescue-20260906` を 2026-09-14 に作成済み**（b6b715ba に剥がれることを read-back 確認）。
  これにより `gc.pruneExpire`（既定2週間）の制限が消え、誤 drop でも `git stash apply stash-rescue-20260906` で**恒久的に**復元可。
  → **`git tag` に `stash-rescue-20260906` が残っていても掃除は未完了ではない**（tag は復元用の保険であって stash 本体ではない）。
- stash 内 untracked の実数は 327 blobs（`git ls-tree -r stash@{1}^3`）。手渡し票の「108未追跡」は
  `git status` が未追跡ディレクトリを1行に集約する数え方の差で、**矛盾ではない**。

関連: [[feedback_handoff_must_be_one_click]] [[feedback_concurrent_sessions_share_worktree]] [[feedback_never_handoff_doable_work]]
