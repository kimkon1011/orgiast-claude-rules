---
status: PROMOTE
count: 4
name: feedback-aujust-deploy-is-same-repo
description: aujust-deploy と aujust-sales-automation は同一 GitHub リポの別ローカルクローン。別リポと誤認すると「cron 二重発火」等の誤診断をする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 188d3d2a-4a03-4843-898d-487bb1c51474
  modified: 2026-08-26T03:38:51.008Z
---

`Downloads/CLAUDE.md配布/aujust-deploy` と `Downloads/CLAUDE.md配布/aujust-sales-automation` は
**同じ GitHub リポジトリ `kimkon1011/aujust-sales-automation` の別ローカルクローン**（`git remote get-url origin` が一致）。
別々のプロジェクトではない。ブランチが違うだけで、`aujust-deploy` 側は `cost-opt-haiku` 等の作業ブランチにいることがある。

両方に `.github/workflows/` が存在し、`cron-polling.yml` `sheets-sync.yml` 等が
**同じ名前で両方に見える**。ワークフロー本数も一致しない（古いクローンには新しい yml が無い）ため、
一覧を並べると「2つのリポが同じ本番 URL を叩いている＝cron が二重発火している」と読めてしまう。

**Why**: 2026-08-26 の Google API 乱打監査で、調査エージェントがこれを
「重複稼働: 両リポジトリが有効なら全 cron が2倍の頻度で発火。aujust-deploy の workflow を無効化せよ」
と最優先級で報告してきた。GitHub 上には1リポしか無いので発火は1系統だけであり、**完全な誤診断**。
指示どおり無効化していれば、意味のない変更を本番リポに入れるところだった。

**How to apply**:
- ローカルに似た名前のディレクトリが2つある時は、**まず `git remote get-url origin` を突き合わせる**。
  ディレクトリ名・ワークフロー一覧・ファイル構成の相似だけで「別リポ」と判断しない。
- サブエージェントが「重複」「二重」「両方が動いている」と報告してきたら、
  リモートURL の一致を確認するまで信じない（[[feedback-codex-reviews-out-of-scope-changes]] と同じで、
  委譲先の報告は削除行・前提まで自分で裏取りする）。
- 片方で編集して片方で `git status` を見ると別物に見えるので、
  作業前にどちらのクローンのどのブランチにいるかを明示する（[[feedback-concurrent-sessions-share-worktree]]）。
- 本番に効く cron は GitHub 上の `main` にある yml だけ。ローカルクローンに古い yml が残っていても発火しない。

## 索引の要約
- remote URLを突き合わせる
