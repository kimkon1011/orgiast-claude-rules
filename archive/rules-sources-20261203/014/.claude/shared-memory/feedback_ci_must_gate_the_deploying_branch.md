---
name: feedback-ci-must-gate-the-deploying-branch
description: pull_request の workflow は base ブランチのファイルが使われる。CI を main にだけ置くと、本番を配信する別ブランチが無検証になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f2491861-c821-4687-8583-7ab3ca92403c
  modified: 2026-08-26T12:06:49.576Z
---

GitHub Actions の `pull_request` イベントで使われる workflow ファイルは **base ブランチのもの**。
だから `ci.yml` に `on: pull_request: branches: [main]` と書くと、
**main 以外を base にした PR には CI が1つも走らない**。

`schedule` も同様に**デフォルトブランチの yml しか発火しない**（他ブランチに同名の cron yml が
残っていても動かない = [[feedback_aujust_deploy_is_same_repo]] の誤診断の原因でもある）。

**Why**: 2026-08-26、aujust で本番は `cost-opt-haiku` の `vercel --prod` CLI デプロイで動いているのに、
PR #69 で追加した CI は `branches: [main]` 限定だった。つまり
**本番に出ない main だけが検証され、本番に出るブランチは完全に無検証**。
実際に PR #76 は typecheck/tests/build が1つも走らないままマージできた（Vercel プレビューのみ green）。
「main が3週間ビルド不可で誰も気付かなかった」([[project_aujust_main_build_broken_202608]]) と
同じ事故が本番側で起きても検出できない状態だった。PR #77 で `cost-opt-haiku` に ci.yml を追加。

**How to apply**:
- **「CI があるか」ではなく「本番を配信するブランチに CI があるか」で判定する**。
  デプロイ元ブランチを特定してから、そのブランチの `.github/workflows/` を実際に `git ls-tree` で見る
- 配信ブランチが default と違うなら、**そのブランチに ci.yml を置く**（main の yml を直しても効かない）
- `push` トリガーまで足すと PR 時と合わせて同じコードを2回検証して Actions 課金が二重になる。
  `pull_request` + `workflow_dispatch` で足りる
- 「PR が Merged」で完了としない。`git show origin/<branch>:<path>` で**実物が入ったか**を見る
  ([[feedback_stacked_pr_never_reaches_main]])

関連: [[feedback_gha_step_silent_skip_on_prior_failure]] [[feedback_aujust_vercel_main_clobbers_prod]]

## 索引の要約
- pull_requestのymlはbase側。mainだけだと配信ブランチが無検証
