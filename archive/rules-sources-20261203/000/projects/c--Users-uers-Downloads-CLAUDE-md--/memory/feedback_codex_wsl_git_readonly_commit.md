---
name: feedback-codex-wsl-git-readonly-commit
description: codex-do.mjs は WSL 経由で Windows パスをマウントするため、そのセッション内での git commit が read-only file system で必ず失敗する。テスト green まではCodexにやらせ、コミットはClaude側(Windows Bash)でやる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 46d638fe-12cb-4a8a-8b23-69b67b7026b7
  modified: 2026-11-06T02:24:49.007Z
  count: 2
---

# Codex(WSL)からの `git commit` は `.git/index.lock: Read-only file system` で失敗する

2026-09-03、ブース制作アプリ（`C:\Users\uers\Downloads\ブース制作アプリ`、Windows パス）に対して
`codex-do.mjs --cwd <同パス>` で実装・テストを委譲したところ、**実装・`node --test` は正常に完走
（2回とも green）したのに、指示した `git add`/`git commit` だけが**
`fatal: Unable to create '.../.git/index.lock': Read-only file system` **で毎回失敗した**。
Codex 自体は `/mnt/c/...` 経由の WSL から動いており、この環境のマウントで `.git` 側だけ
書き込みできない構成になっている（ワークツリーのファイル自体は書ける）。

## How to apply
- ブース制作アプリのような Windows パス配下のリポジトリで Codex に委譲するときは、
  **「テストが green になるまで」だけを Codex のゴールにし、コミットは求めない**か、
  求めても失敗を前提に指示文へ「`.git` が read-only で失敗したら、コミットせず変更内容だけ
  報告してよい」と明記しておく（失敗を異常終了として無駄なリトライをさせない）
- 実際のコミットは **Claude 側（Windows ネイティブの Bash tool）で** `git status --porcelain`
  → 対象ファイルだけ `git add <個別ファイル>` → `git commit` する。Codex 側の変更はワークツリーに
  ちゃんと残っているので、このリレーで問題なく完結する
- 同じ現象が起きるかは環境依存（WSL ディストリのマウントオプション次第）の可能性があるので、
  他リポジトリでも初回は疑ってかかる

## 追記 2026-11-02（日帰り出張 PR #1414 で4回失敗して確定）
- cwd 直下の `.git` は書けないので、`git worktree add` も失敗する（変更ゼロで終わる）。cwd の**中に clone** させる（`./.wt/<名前>` に clone → その中で作業）と、ステージまでは進んだ。コミットは時間切れで未確認なので、上と同じく Claude 側でコミットする
- `chdir(/mnt/c/...) failed 5`（WSL Relay ERROR）が出たら、2つの原因を疑う。
  ①AppData\Local\Temp（scratchpad）配下のフォルダ、またはそこから Move-Item したフォルダは、ACL を引き継いで WSL から入れない → cwd は Downloads 配下の、元からあるフォルダにする
  ②Bash tool の run_in_background から起動すると、同じ cwd でも failed 5 になった。**PowerShell tool の run_in_background から起動すると通った**
- 切り分け: `wsl -d Ubuntu --cd "<Windowsパス>" -- pwd` を PowerShell で実行し、exit 0 なら経路（Bash tool）を疑う

関連: [[feedback_local_only_repo_has_no_safety_net]]
