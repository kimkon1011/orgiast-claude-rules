---
name: feedback-pr-land-cd-worktree-locks-session
description: Bash で cd <worktree> すると作業場所が移り、STALE-WORKTREE フックとレーン制限で以後のシェルが全部止まる。worktree add の前に同じパスがあるか確かめる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 415d30ce-aa69-4698-a88b-eaef883d9b0a
  modified: 2026-12-02T18:10:02.761Z
---

2026-12-03 03時台 無人 008: `git worktree add ... C:/Users/user/work-008/wt-ledger-1203` が「already exists」で失敗した（別セッションが1時間前に同じ名前で作り、台帳2行を e3e8eb01 でコミット済み）。それでも続けて実行した cherry-pick がその worktree で衝突し、`cd $W; pr-land` で PR #3124 が出た。そのあとセッションの作業場所が worktree のまま残り、STALE-WORKTREE フックと「cd X &&」の拒否、レーン制限（直接8回）が重なった。結果、Bash・PowerShell・サブエージェント・codex-do が全部止まった。

**Why:** 作業場所が残ること、`&&` を使わず `;` でつないで止まらずに進んだこと、フックが cwd で判定することが重なった。並行セッションは同じ目的を同じ名前で作る。

**How to apply:**
- worktree のパスには必ずセッション固有の接尾辞（時刻＋乱数）を付ける。add が失敗したら、その後のコマンドを実行しない（`set -e` で止めるか、コマンドを分ける）。
- Bash で `cd <worktree>` は使わない。pr-land に cwd 指定が無ければ、PowerShell の `Start-Process -WorkingDirectory` か `git -C` で済ませる。
- 直接ツールを7回使ったら、残りは codex-do に任せる。
- 後始末（cherry-pick --abort・PR#3124 の確認）は C:/Users/user/work-008/s1203/HANDOFF.md に書いた。
