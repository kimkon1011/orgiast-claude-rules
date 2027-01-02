---
name: feedback-no-cd-into-worktree-unattended
description: 無人セッションで Bash を作業ツリーへ cd しない。STALE-WORKTREE と lane-guard の両方に止められ、戻れなくなる
metadata:
  type: feedback
  originSessionId: 9cd87b70-fab5-4ce4-93ac-099179da4525
  modified: 2026-11-23T17:31:55.311Z
---

作業ツリー（Downloads/wt-*）へ `cd` すると、以後の Bash と PowerShell はすべて STALE-WORKTREE フックに拒否される。nightly-repo へ戻る `cd` も、直接のツール呼び出しが7回を超えると lane-guard に拒否される。この2つが重なると、そのセッションでは何も実行できなくなる（2026-11-24 実害）。

**Why:** pr-land.mjs は cwd のリポジトリを前提にしているため、cd したくなる。
**How to apply:** 作業ツリーの操作は `git -C <wt>` か、codex-do の `--cwd <wt>` で行う。push と PR 作成は、最初から codex-do の指示書に入れる。pr-land は nightly-repo を cwd にして実行する。恒久策の候補【夜間】: STALE-WORKTREE フックで、nightly-repo へ戻る `cd` だけは通す。関連: [[project_lane_guard_budget_misjudge]] [[feedback_pr_merge_cwd_nightly_repo]]

2026-11-28 対話セッションでも再発（PR #2957 着地時）。対話でも worktree へ cd しない。cd した場合は次のターンの最初の1手で `cd nightly-repo` を単独実行すると抜けられる（lane-guard はターン単位）。
