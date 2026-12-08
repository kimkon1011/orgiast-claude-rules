---
name: reference-orgiast-main-hourly-sync
description: C:/Users/uers/orgiast-main は毎時 origin/main へ自動追従する。未追跡ファイルを残すと同期が止まり rescue ブランチが量産される
metadata: 
  node_type: memory
  type: reference
  originSessionId: 80a18137-7450-493e-b44e-82b8bd8eddd6
  modified: 2026-09-24T13:00:47.250Z
---

`C:\Users\uers\orgiast-main` は手で管理するクローンではなく、**Windows タスク `OrgiastSyncMainTree` が毎時**（トリガー `PT1H`）`C:\Users\uers\.claude\tools\sync-orgiast-main.ps1` を実行して `origin/main` へ追従させている常設ツリー。

- **detached HEAD は正常**。ブランチ上で `reset --hard` すると未 push コミットが ref ごと消えるため（2026-09-22 実害）、スクリプトが意図的に detach してから追従する
- 追従前に `git status --porcelain` を見て、**汚れていたら破壊的操作をせず救済ブランチ `rescue/sync-orgiast-main-<stamp>` へ退避して同期をスキップ**する（2026-09-11 に Codex の実装2件が `reset --hard` + `clean -fd` で履歴にも残らず消失した事故の対策）
- 除外されるのは `.fleet-mail-write` ではなく **`.fleet-mail-work` のみ**。それ以外の未追跡ファイルが1つでもあると毎時スキップ＋rescue ブランチ量産になる

**How to apply:**
- Codex やサブエージェントに `orgiast-main` 直下で作業させたら、**終わった後に `git status --porcelain` を確認して未追跡ファイルを片付ける**（scratchpad へ退避。消すな）。2026-09-24 に着手印ファイル・検証記録の3件が残っていた
- PR をマージした直後にローカルが古くて慌てる必要はない。次の毎時同期で追う。急ぐときだけ `git -C C:/Users/uers/orgiast-main checkout <sha>` で先回りする（detached のままにすること）
- このツリーで作業するなら worktree を切る（`git worktree add`）。直接編集した未コミットの成果は毎時消えかけると思ってよい

関連: [[feedback-green-tests-are-not-working-code]] [[feedback-concurrent-sessions-share-worktree]]
