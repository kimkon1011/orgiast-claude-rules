---
name: feedback_orgiast_main_tree_is_wiped_hourly
description: C:/Users/uers/orgiast-main は毎時 reset --hard される追従専用ツリー。Codex の委譲先にすると成果が消える
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 068af9b3-8fab-4587-8828-72a42243c984
  modified: 2026-09-22T02:23:36.866Z
---

`C:/Users/uers/orgiast-main` は `OrgiastSyncMainTree`（毎時 05 分）が `~/.claude/tools/sync-orgiast-main.ps1` で `git reset --hard origin/main` + `git clean -fd` する **origin/main 追従専用ツリー**。ここを `codex-do.mjs --cwd` の委譲先にすると、未コミット成果が最大1時間以内に消える。未追跡ファイルも消える。

**Why:** スクリプト冒頭に「hook 専用で誰も編集しないため reset --hard / clean で問題ない」と書かれていた前提が、Codex の委譲先として使われ始めた時点で崩れていた。2026-09-11 に実装・テスト通過まで確認した2件（settings-quality-guard の model 正規化、mobile-sessions の待機1本化）がコミット前に消え、git 履歴にも残らなかった。11日間「完了したはずの対策が効いていない」状態が続いた。ブランチ上で `reset --hard` すると**そのブランチの ref ごと**巻き戻るため、ローカルコミットも消える（2026-09-22 11:05 に実測）。

**How to apply:** 委譲先は `C:/Users/uers/Downloads/orgiast-claude-rules`（共有 .git の main worktree）か専用 worktree にする。orgiast-main を使うなら、Codex の完走後に**必ず即コミットして push** する。2026-09-22 に sync スクリプトへ「汚れていたら破壊的操作をせず `rescue/sync-orgiast-main-<stamp>` へ退避して push し、next-session.md に起票」「ブランチ上なら detach してから reset」を入れたので、消える代わりに救済ブランチが増える。救済ブランチが出ていたらレビューして本流へ移す。同種の `reset --hard` / `clean -fd` は `nightly-bootstrap.ps1`・`auto-session-launcher.mjs`・`hook-tree-selfheal.mjs` にもあるので、新しい無人ジョブを作る時は対象ディレクトリが人や Codex の作業先でないか確認する。

関連: [[feedback_concurrent_sessions_share_worktree]] [[feedback_never_handoff_doable_work]]
