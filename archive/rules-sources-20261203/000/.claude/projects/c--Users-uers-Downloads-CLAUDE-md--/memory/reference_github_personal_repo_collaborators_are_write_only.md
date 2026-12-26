---
name: reference-github-personal-repo-collaborators-are-write-only
description: 個人アカウント所有の GitHub リポは collaborator が write 固定で Admin/Maintain を付けられない
metadata:
  node_type: memory
  type: reference
  originSessionId: a8106b73-bea0-4e95-818c-246ea6f46ca0
  modified: 2026-10-04T05:13:59.317Z
---

GitHub の **個人(User)アカウントが所有するリポジトリ**では、collaborator の権限は **write 固定**。Add people のダイアログに Role の選択肢が出ず、API で `PUT /repos/{owner}/{repo}/collaborators/{user}` に `permission=admin` を渡しても無視されて write になる。Read / Triage / Write / Maintain / Admin を選べるのは **Organization が所有するリポだけ**。admin 相当を持てるのはそのリポの所有者アカウント本人のみ。

`seisaku-team-org` は名前に org と付いているが **type: "User"**（id 227009391、2025-08-17 作成）。配下の makimono-cli / makimono-listings / makimono-plugin 等はすべて個人リポ扱いになる。

**影響と回避策:**
- 外部メンバーに admin を渡したい → **本物の Organization を作ってリポを移管する**しかない。移管後は Role 選択が出る。
- write で足りるか先に確認する: push と **PR のマージ**は write でできる。できないのは repo settings の変更・collaborator の追加・Secrets の管理・リポ削除。
- MCP Server Registry の `io.github.<name>` 名前空間は repo の admin 権限ではなく**そのアカウント本人の OAuth** で取るので、collaborator の権限とは無関係。

**実害 (2026-10-04):** 西さんの「admin（または maintain）で招待してほしい」という依頼に対し、個人リポであることを確認せず「Admin を選んでください」という手順を kim に渡した。Role の選択肢が存在しないため kim の手が止まり、さらに「一度キャンセルして選び直す」と指示した結果、西さんの write 権限まで消えた（`gh api repos/seisaku-team-org/makimono-cli/collaborators` が所有者1件のみになった）。権限の話をする前に `gh api users/<owner> --jq .type` で **User か Organization か**を確認すること。

関連: [[feedback-always-state-which-account-opens-the-url]] / [[feedback-external-state-evidence-expires-across-sessions]]
