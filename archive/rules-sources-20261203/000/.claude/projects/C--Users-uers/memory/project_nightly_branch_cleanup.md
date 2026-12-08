---
name: project_nightly_branch_cleanup
description: nightly-repo ローカルブランチ1052本の分類結果と削除許可 ask（11/22）。rescue 退避の大半は .work-* ログだけ
metadata:
  node_type: memory
  type: project
  originSessionId: fe6425d4-60e1-42c0-aea3-2abfa55bbd5f
  modified: 2026-11-22T13:18:45.298Z
---

2026-11-22 21時実測: nightly-repo ローカルブランチ1052本 = マージ済み136／パッチ同等51／使用中(worktree)155／未取り込み710。未取り込みのうち rescue/ の342本は `.work-discord-autoreply-quiet-log` だけ、7本は空か .codex/agents だけ、4本は内容同一。削除候補540本の一覧 C:\Users\uers\Downloads\nightly-branch-delete-candidates-20261122.tsv、kim-inbox ask ki-20261122130540-3b68（回答待ち）。

**Why:** rescue 退避が `.work-*` ログディレクトリを拾う。nightly-repo では .git/info/exclude の `.work-*/` だけで除外され、リポの .gitignore には無い。
**How to apply:** 「可」なら削除直前に for-each-ref 全一覧＋SHA を保存してから540本だけ `git branch -D`。恒久策はリポ .gitignore に `/.work-*/` を足す PR（PR#2563 と同型、Codex・0:00以降）。無人では next-session.md 編集不可なので引き継ぎは kim-inbox info ki-20261122131118-fb29。関連 [[feedback_unattended_next_session_edit_denied]]
