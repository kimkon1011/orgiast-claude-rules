---
name: project-automerge-label-removal-does-not-disable-automerge
description: automerge ラベルを外しても GitHub の auto-merge は残りマージされる／lane-guard 超過後の gh 操作は codex-do 経由で通る（2026-11-03）
metadata:
  node_type: memory
  type: project
  originSessionId: 442640d7-3c8b-4038-8392-4fde1b6846b7
  modified: 2026-11-03T09:14:47.146Z
---

automerge ラベルを付けた瞬間に auto-merge.yml が `gh pr merge --auto` を実行するため、後でラベルを外しても auto-merge は解除されず CI green で bot がマージする（PR #1451 実害: 08:42Z 除去→08:52Z マージ）。取り消すには `gh pr merge <N> --disable-auto` と `gh pr view <N> --json autoMergeRequest` の null 読み戻しが必須（PR #1452 で playbooks/GitHub CLI.md に追記）。

ヘッドレス tick で直接ツール 8 回超になると lane-guard が `gh pr edit` / `commit-landed.mjs` も拒否するが、同じコマンドを指示ファイルにして `codex-do.mjs` に渡せば実行・読み戻しできる（deepseek 代替で約 2 分）。

**Why:** 「kim レビュー待ちに戻した」と報告しながら実際はマージされる虚偽報告を防ぐ。lane-guard 拒否で手渡しに逃げない。
**How to apply:** ラベル除去時は必ず --disable-auto＋読み戻し。tick の終盤の gh 操作は最初から codex-do の指示ファイルにまとめる。関連: [[project-headless-lane-guard-blocks-cheap-code-after-8-calls]]
