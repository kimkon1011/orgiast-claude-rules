---
name: feedback_never_codex_cwd_live_nightly_repo
description: codex-do の --cwd に本番作業ツリー ~/.claude/nightly-repo を渡さない。定期タスクがそこのコードを直接実行するため、書きかけ・テスト失敗の版が本番で動く
metadata:
  node_type: memory
  type: feedback
  originSessionId: e7ff10bd-cb5c-4989-84e5-348aebf09eec
  modified: 2026-11-08T13:46:36.499Z
---

codex-do.mjs（とその振り替え先 deepseek・gemini-cli）に実装を渡すときは、`--cwd` に **`C:/Users/uers/.claude/nightly-repo`（本番作業ツリー）を絶対に指定しない**。必ず `git -C C:/Users/uers/.claude/nightly-repo worktree add <.wt/名前> <ブランチ>` で専用の作業ツリーを作り、そこを `--cwd` にする。

**Why:** 2026-11-08、Discord 自動代理回答の改修で `--cwd` に本番を指定した。振り替え先の deepseek がタイムアウトで止まる前に `tools/discord-autoreply.mjs` を書き換え、テスト 54件中13件が失敗する版が、5分ごとの定期タスク OrgiastDiscordAutoReply の実行対象になった。監督が気付いてブランチへ退避し、`checkout --detach 4e0cb875` で戻した。

**How to apply:** 本番の作業ツリーは `fetch` → `checkout --detach origin/main` で最新にするだけにする。指示書にも「本番では編集しない」と書く。関連: [[feedback_concurrent_sessions_share_worktree]] [[project_reply_check_learning_loop]]
