---
status: PROMOTE
count: 4
name: feedback-check-codex-prompts-before-claiming-todo
description: session-claims は閉じたセッションの成果を拾わない。残TODO着手前に ~/codex-prompts の同主題フォルダと 管理者-inbox を確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: f9922a42-1e9d-4682-8608-7ed569adeac8
  modified: 2026-11-18T05:53:31.252Z
---

session-claims --filter は「着手中」の宣言しか落とさない。並行セッションが成果物を作って閉じ、next-session.md の行を更新しなかった場合、その残TODOは未着手に見える（2026-11-18 X-0026: 原稿Docと 管理者-inbox ask ki-20261118045807-4d67 が既にあったのに候補に残った）。

**Why:** 同じ成果物を二重に作り、管理者 の確認を2回に増やすところだった。無人実行では next-session.md の Edit が sensitive file として拒否されることがあり、行の更新漏れは起こりうる。

**How to apply:** 目的を宣言したら着手前に `ls -t ~/codex-prompts | grep <主題>` と `管理者-inbox.mjs --list | grep <主題>` を当てる。成果物があれば完了条件を読み戻しで確認し、着手しない。[[project-015-delegate-in-dedicated-worktree]]
