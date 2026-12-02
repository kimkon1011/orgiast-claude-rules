---
name: feedback_untracked_tool_breaks_nightly
description: 夜間ランナー用のツールを作ったら必ず push する。未追跡のままだと無人セッションは別実装を作り直して詰まる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4579de19-accb-42c6-9f1d-c1e8258f1c5d
  modified: 2026-09-05T13:48:24.990Z
---

無人セッション（auto-session）が使うツールを作ったら、**その場で commit → push して origin/main に載せるまでが実装**。作業ツリーに置いただけ（`git status` が `??`）で終えてはいけない。

**Why**: 2026-09-03 に Google タスク読み書き用の `tools/gtasks.mjs`（GASキュー経由・実データで成功を実測）を作ったが push を忘れた。無人セッションが使うのは `~/.claude/auto-session-repo`（origin/main を pull する別チェックアウト）なので、そこには存在しない。結果、夜間セッションは「ツールが無い」と判断して**同名の別実装を自作**し（Tasks API 直叩き・PR #255）、DWD スコープ未登録で `unauthorized_client` に当たり、「kim が Admin Console でスコープ追加するまで着手不可」という誤った結論を memory に書いて後続セッションまで止めた。**4日間・9件着手して Google タスク側の反映はゼロ**。動く実装が手元にあったのに、それが届いていなかっただけ。

**How to apply**: (1) 無人セッション向けのツールは push まで一気にやる。(2) 完了報告の前に `git status --porcelain <作ったファイル>` を見て `??` が無いことを確認する。(3) 無人セッション側が「ツールが無い」と言い出したら、まず origin/main に有るかを確認する（作り直させない）。(4) 同名ファイルの別実装が生まれていたら、**実測で動いたほうを残す**。関連: [[feedback_gtasks_tool_missing]] / [[feedback_verify_with_real_data]]
