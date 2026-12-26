---
name: feedback-scheduled-jobs-need-pinned-checkout
description: 定期実行ジョブを「人が checkout を切り替える作業ツリー」から起動してはいけない。固定 worktree に pin して実行経路をブランチから切り離す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2f37bd14-844c-4a80-b277-687982bff7df
  modified: 2026-08-27T04:53:28.821Z
---

**スケジュールタスク／cron が実行するスクリプトの置き場所は、対話セッションが checkout を切り替えるツリーであってはならない。**

**Why:** 2026-08-27、`OrgiastAutoSession` は共有クローンの `tools/auto-session.mjs` を直接実行していた。
このリポジトリは同時に20セッションが共有する作業ツリーなので、夜間に走るコードは
**「たまたま誰かが checkout していたブランチの、未コミットで編集途中のファイル」**になる。
実際そうなっていた: main にマージ済みの修正が入らず、代わりに別セッションが編集中の
`auto-session.mjs` が今夜走る寸前だった。CI も PR も無関係に迂回される
——**配信されるコードを決めているのは「マージ」ではなく「その瞬間の HEAD」**だった。
[[feedback_ci_must_gate_the_deploying_branch]] と同じ構図（検証したものと配信されるものが違う）。

**How to apply:**
- 定期実行の起点は**専用の固定 worktree**にする。`git worktree add --detach <pinned> origin/main`。
  ランチャーが毎回 `checkout --detach origin/main` → `reset --hard origin/main` → `clean -fd` して自己更新する。
- 共有ツリーには **`fetch` しかしない**。`checkout` / `pull` / `reset` は他セッションの HEAD を奪う
  （[[feedback_concurrent_sessions_share_worktree]]）。
- **必ず `--detach`**。ブランチを取ると共有ツリー側で同じブランチを checkout できなくなり、
  さらに次回の `reset --hard` が**そのブランチの ref ごと**動かす。detach を reset より前に置く。
- 更新失敗（ネットワーク断）で夜間実行が丸ごと消えないよう、**既存 tree があれば古いままでも起動する**。
- 判定は「ディレクトリがあるか」ではなく**「起動対象ファイルがあるか」**。
  worktree add が途中で失敗すると空ディレクトリだけ残り、存在判定を素通りする。
- 一般則: 「このジョブが実行するファイルは、誰かの手元の状態で変わりうるか？」を必ず問う。
  変わりうるなら、そのジョブは検証されていない。

関連: [[project_auto_session_runner]] [[feedback_distributed_script_cache_and_versioning]]

## どのツリーから何が走るか（2026-08-31 実測）
- **夜間バッチは共有ツリーから離れた**。`OrgiastNightlyBatch` は `~/.claude/nightly-repo/tools/nightly-bootstrap.ps1`
  経由（`-Target tools\nightly-batch.ps1`）に変わり、bootstrap が毎回 `fetch origin main` + `reset --hard origin/main`
  するので常に最新 main で走る（PR #191）。ログは `~/.claude/logs/nightly-bootstrap-<日付>.log`。
- **共有ツリー `~/Downloads/orgiast-claude-rules` からはまだ8本走る**: ClaudeDailyDriveBackup /
  ClaudeNightlyReloadVSCode / OrgiastBoothFeedbackIntake / OrgiastEveningDigest / OrgiastFeedbackIntakeFast /
  OrgiastFleetPoller / OrgiastMorningBatch / OrgiastPlaudToTldv。加えて **settings.json の hook 26本**と
  **`/session-close`（close-session.mjs → next-session-launch.mjs）**もここを実行する。
  → **このツリーが main から遅れると、8本＋hook＋session-close が古いコードで走る**。
- 2026-08-31 時点でこのツリーは `feat/pc-hardware-spec` に停泊して main から91コミット遅れていた。
  `main` の名前は放棄済み worktree（`...835ae155.../scratchpad/wt-trust`）が掴んで二重チェックアウト不可だったため、
  `origin/main` を追跡する **`sync/main`** という別名ブランチで運用している（内容は origin/main と完全一致）。
- **`sync/main` は WIP を載せる場所ではない**。気付いた人が `git pull --ff-only` してよい（tracked dirty 0 を確認してから）。
  自分の作業は専用 worktree で行う。
