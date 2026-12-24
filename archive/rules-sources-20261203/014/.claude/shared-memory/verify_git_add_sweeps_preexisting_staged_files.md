---
name: verify-git-add-sweeps-preexisting-staged-files
description: git add で特定ファイルを指定しても、index に前から残っていた別作業のステージ済みファイルが一緒にコミットされる。commit 前に git diff --cached --name-only で実際の対象を確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8ef840b8-52b4-460b-910c-dcb1fe8ff92b
  modified: 2026-10-01T06:28:44.140Z
---

`git add -- <file1> <file2>` でファイルを明示しても、**index に以前から残っていたステージ済みの変更は index に残ったまま**で、続く `git commit` がそれらも一緒に取り込む。コミット前に必ず `git diff --cached --name-only` を実行し、**意図したファイルだけが並んでいることを確認**してから commit する。

**Why:** 2026-10-01 の rules-sync merge で、`git add -- ONBOARDING.md rules/gas.md` の2ファイルのみを意図したのに、前セッションがステージしたまま放置していた5ファイル（`tools/hub-push.mjs` 等）を巻き込んでコミットした。`git status` を事前に見ていたが「M」表示だけでは**ステージ済みか未ステージかを読み違える**（`git status --short` の1列目がステージ、2列目が作業ツリー）。並行セッションが作業ツリーを共有する運用（[[feedback-concurrent-sessions-share-worktree]]）では、index に他セッションの途中成果が載っている前提で動く必要がある。

**How to apply:**
- commit 直前に `git diff --cached --name-only` を出力し、想定リストと突き合わせる。一致しなければ `git restore --staged -- <巻き込んだファイル>` で外す。
- すでにコミットしてしまったら `git reset --soft HEAD~1` → 不要分を `git restore --staged` → 再 commit → **外した分を `git add` で元のステージ状態に戻す**（単に unstage したままにすると他セッションの状態を壊す）。
- 無関係な変更が多いリポジトリで main 向けの PR を作るときは、作業ツリーを触らずに `git worktree add --detach <tmp> origin/main` で隔離し、そこで編集・commit・push する。ブランチ切替による巻き込みも防げる。
- 他セッションのローカルブランチを `git push` でリモートへ出さない。未公開の途中成果を公開することになる。push するなら `origin/main` 起点の自分のブランチへ。

関連: [[feedback-classifier-coexistence-bash-rules]] / [[verify-readback-after-write]]
