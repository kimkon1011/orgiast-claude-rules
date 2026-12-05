---
name: feedback-codex-delegation-needs-deps-preinstalled
description: 新しく切った git worktree には node_modules が無い。依存を整えずに Codex へ委譲すると、Codex の予算が npm install に消え、headless では 600s で背景化→ターン終了で kill される。委譲前に監督が依存を完走させる
metadata: 
  node_type: memory
  type: feedback
  count: 1
  originSessionId: 6a62e765-3511-4c8a-8171-eb0ad3a341bc
  modified: 2026-09-20T18:23:23.529Z
---

# worktree へ委譲する前に依存を整える（node_modules は worktree に付いてこない）

`git worktree add` で origin/main から切った作業ツリーには **`node_modules` が存在しない**（gitignore 対象）。
そこへ `codex-do.mjs` で実装を委譲すると、Codex は**予算のほぼ全部を `npm install` に食われ**、
本来の実装・検証まで届かない。

**実測 2026-09-21**（purchasing-management-app Issue #7 / PR #16）:
- 監督が `git worktree add ... origin/main` で `pma-wt-issue7` を作り、そのまま Codex へ委譲
- Codex はコード変更自体は完遂（route / component / lib / tests / docs を書いた）が、
  `npm install` が終わらず検証コマンドに到達しなかった
- さらに **Bash ツールの 600s 上限でプロセスが自動的に背景化**。
  このセッションは `claude -p` のヘッドレス1回きりなので、**ターンを終えた瞬間に子プロセスごと kill される**＝
  背景化した委譲は待てない。結果、監督が「中断 → node_modules 充足 → typecheck/lint/test/build → commit/push/PR」を全部やり直した

**Why:** §1.18 で「実装は Codex、検証は監督」と決めているのに、
**検証の前提（依存の存在）を整えずに委譲した**のが原因。検証を監督がやるのは仕様どおりだが、
Codex に `npm install` を踏ませた分の予算と時間が丸ごと無駄になった
（＝「手渡した作業を後で自分でやった」の実体はここ）。

**How to apply:**
1. 新規 worktree へ実装委譲するときは、**委譲の前に監督が `npm install --no-audit --no-fund` を完走させる**。
   その worktree の `node_modules` と `.bin`（`tsc` / `vitest` / `next`）の存在を確認してから渡す。
2. 委譲プロンプトの完了条件に**検証コマンドを書かない**。§1.18 どおり検証は監督の担当なので、
   最初から自分のタスクリストに入れる（Codex には「ファイル変更のみ」と明示する）。
3. headless（`claude -p` 1回きり）では `--timeout` を **600 秒未満**にする。
   超えると Bash が自動で背景化し、ターン終了でプロセスごと殺されるため「委譲したのに待てない」状態になる。
4. 既に壊れた/不完全な `node_modules` が残っている場合は、**再帰削除は classifier に拒否される**ので、
   削除ではなく `npm install`（非破壊・増分）で充足させる。

関連: [[feedback-codex-report-green-but-windows-fails]] [[feedback-codex-stale-base-reverts-merged-work]]
[[feedback-concurrent-sessions-share-worktree]] [[feedback-handoff-regret-root-cause-every-time]]
[[feedback-classifier-coexistence-bash-rules]]
