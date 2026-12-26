---
count: 2
name: feedback-codex-rescue-classification-verify
description: rescue ブランチの「main 取込済み」判定を Codex に任せると誤る。git cherry の + とファイル差を監督が抜き取りで確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 563e5c7a-287e-4155-9372-783850ec7329
  modified: 2026-11-17T18:12:29.660Z
---

2026-11-18、rescue ブランチ 13本の分類を Codex（gpt-5.6-sol、--kind verify）に任せたら、2件の誤りがあった。①153011 を「同等実装済み」としたが、`git cherry` は4件すべて `+` で、deadline-detect の席なしスキップ修正は main に無かった。②根拠に挙げた 7c1e0531 は main の祖先ではなく、OPEN の PR #2280 にしか無かった。

**Why:** 削除承認を誤った分類で出すと、未取込の修正が消えて取り返せない。

**How to apply:** 「A=取込済み」と判定されたブランチは、削除承認に回す前に監督が `git cherry origin/main <SHA>`、`git merge-base --is-ancestor <根拠SHA> origin/main`、ファイルごとの `git diff --quiet <SHA> origin/main -- <f>` で抜き取り確認する。差が残るファイルは中身の hunk を main と照合する。gh は `git credential fill` の password を GH_TOKEN に入れて使う（[[project-015-delegate-in-dedicated-worktree]]）。
