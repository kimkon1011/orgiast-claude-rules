---
name: feedback_codex_pnpm_breaks_worktree_junction
description: 委譲先が worktree で pnpm install を打つと node_modules の junction が実ディレクトリに置き換わり、以後の検証が全部嘘になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1b1c026e-2157-4003-a942-b2e703cf474e
  modified: 2026-08-31T13:38:55.138Z
---

git worktree で作業する時、`node_modules` は本体リポジトリへの **Windows ジャンクション**を張る（毎回 install しないため）。
2026-08-31、Codex が「pnpm ストアが書込不可」を回避しようとして worktree で `pnpm install` 相当を実行し、
**ジャンクションが実ディレクトリで置き換わった**（`pnpm-workspace.yaml` も勝手に生えた）。
結果、`node_modules/typescript/bin/tsc` が存在しない部分インストールになり、
`./node_modules/.bin/tsc` も `.bin/tsx` も `MODULE_NOT_FOUND` で落ちた。
Codex は「tsc 通過 / 46 pass」と報告していたが、**その環境では再現できない**状態だった。

**Why:** 委譲先は環境の由来（ジャンクション）を知らないので、依存が動かないと install で直そうとする。
そして「自分の手元では通った」という報告だけが残り、監督が同じコマンドを打つまで誰も気づかない。

**How to apply:**
- 委譲の指示文に **「`pnpm install` / `pnpm exec` を実行するな。`node node_modules/typescript/bin/tsc --noEmit` と
  `node node_modules/tsx/dist/cli.mjs --test test/*.test.ts` の形で直接叩け」** と明記する（`pnpm exec` も store を触りに行く）。
- 復旧は `cmd /c rmdir /s /q node_modules`（**`Remove-Item -Recurse` は使わない**。ジャンクションだと本体を消す）→
  `New-Item -ItemType Junction` を張り直す。
- **委譲後は必ず監督が自分でテストとビルドを回す**。委譲先の「pass」は環境ごと壊れていることがある
  → [[feedback_codex_tests_can_hide_broken_feature]] [[feedback_concurrent_sessions_share_worktree]]
