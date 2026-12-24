---
status: PROMOTE
count: 4
name: feedback-autosession-target-repo-mismatch
description: auto-session の固定規約が指す [path] は orgiast-claude-rules のクローンで assign-app を含まない。assign-app の実体は [path] cr568/assign-app）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 579e1f3e-fd5f-4501-bec8-dc12c1c9915d
  modified: 2026-09-26T15:57:12.528Z
---

auto-session の起動プロンプトには「実際の作業対象リポジトリは `[path]`。git は必ず `git -C [path]` の形で実行し、codex-do.mjs は `--cwd [path]` を付ける」という固定規約が入るが、**2026-09-27 実測ではこの規約は対象と食い違う**。

実測:
- `[path]` の remote は `https://github.com/kimkon1011/orgiast-claude-rules.git`、HEAD は `detached at origin/main`。assign-app のコードを1つも含まない。
- assign-app の実体は **`[path]`**（remote `https://github.com/cr568/assign-app.git`、branch `master`、project CLAUDE.md／`docs/`／`.steering/` あり）。auto-session の目的文自身も「アサイン自動化アプリ（[path]

**Why**: 規約どおりに動くと、assign-app のタスクを orgiast-claude-rules のクローンに対して実行しようとして全作業が空振りする。実際 2026-09-27 の auto-session は `--cwd` を `[path]` に読み替えて回避し、PR #25 をマージできた。一方 `.claude/auto-session-repo` 側は auto-session-launcher / cheap-code.mjs の**ランナー自身の実行体**としても使われており（`node [path]` が常駐）、この2用途が同じパスに同居しているのが混乱の元。

**How to apply**:
- auto-session で assign-app を触るときは、規約の `auto-session-repo` を**そのまま使わない**。目的文に書かれた実リポジトリ（`[path]`）を `--cwd` と `git -C` に使う。
- 判別方法: `git -C <path> remote -v` を見る。`cr568/assign-app` なら assign-app、`kimkon1011/orgiast-claude-rules` ならルール配布リポジトリ。
- どちらのリポジトリでも「他セッションと作業ツリーを共有している」前提は同じなので、`git add -A` を避けてパス指定 add は維持する。

関連: [[feedback-fork-pr-never-automerges]] [[assign-app-project]]

## 索引の要約
- auto-session の固定パス auto-session-repo は orgiast-claude-rules のクローン。assign-app は d:CLAUDE.md配布