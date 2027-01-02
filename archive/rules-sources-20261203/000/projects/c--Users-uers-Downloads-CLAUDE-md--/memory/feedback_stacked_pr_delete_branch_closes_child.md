---
name: feedback-stacked-pr-delete-branch-closes-child
description: 積み上げPR(子の base が親ブランチ)で親を `gh pr merge --delete-branch` すると子PRは GitHub が自動 close する。子を先に main へ retarget するか、親を消さない
metadata:
  type: feedback
---

**事象(2026-09-07)**: 仕様A→B→C を積み上げPR(#291→#294→#297)で出し、#291 を `--delete-branch` で squash マージ → base を失った #294 が自動 CLOSED。さらに #306(Bのrebase版)を `--delete-branch` でマージ → 子 #307 も CLOSED。毎回「main 宛てに PR を作り直す」羽目になった。
また squash マージ後の子は親コミットを含むため main と競合する(#294 は #300/#303 とも競合)。force-push は harness が拒否するので、rebase 後は**新ブランチ名で push して PR を作り直す**しかなかった。

**Why:** GitHub は base ブランチが削除された PR を close する(再 open 不可)。squash は履歴を作り直すので、子ブランチの親コミットは main から見て別物になる。

**How to apply:**
- 積み上げるなら、親をマージする**前に** `gh pr edit <子> --base main` で子を retarget し、そのあと親を `--delete-branch` する。または親は `--delete-branch` 無しでマージし、全部入ってから枝を消す。
- 最初から積み上げない選択が最も安い: 仕様ごとに **main 基点の独立ブランチ**にし、依存があるなら1本のPRにまとめる。
- squash 後に子が競合したら、`git rebase --onto origin/main <親の最終コミット>` で親コミットを落とし、**新ブランチ名**で push → 新PR(force-push は使えない前提)。
- `gh pr merge` / `gh pr create` は allow 済み(settings.json `Bash(gh pr merge:*)` 等)。`git push --force*` は harness が拒否。
