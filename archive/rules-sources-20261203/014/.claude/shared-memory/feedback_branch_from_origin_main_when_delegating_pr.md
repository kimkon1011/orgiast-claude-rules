---
count: 2
name: feedback_branch_from_origin_main_when_delegating_pr
description: PR作成を委譲するときは「origin/main から切る」「git diff origin/main --stat でファイル数を自己検証」を指示に必ず入れる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5c448df1-da77-403c-9e83-28b939b00f94
  modified: 2026-10-02T14:16:40.962Z
---

サブエージェント／Codex に「ブランチを切って PR を作れ」と委譲するときは、指示に必ず次の2行を入れる。

1. **ブランチは `origin/main` から切る**（`git fetch origin` → `git checkout -b <branch> origin/main`）。ローカル `main` から切らせない。
2. **`git diff origin/main --stat` を実行し、変更ファイル数が想定どおりであることを自分で検証してから PR を作る**。

**Why:** orgiast-claude-rules のようにローカル `main` が他セッションの未push コミットを抱えているリポでは、ローカル main から切ると**それらが丸ごと PR の差分に乗る**。2026-10-02 の実害: 2ファイルのつもりの PR #617 が **21ファイル**（STANDARD-PC-SETUP.md / hub-push.mjs / rate-budget.mjs など無関係な5コミット分）になり `mergeable: CONFLICTING`。作り直し（#618）に1往復まるごと余分にかかった。`git add -A` 禁止だけでは防げない — 混入源は作業ツリーではなく**ブランチの切り元**だった。

**How to apply:** 委譲の仕様書テンプレに上記2行を常備する。受け取った報告は鵜呑みにせず `gh pr view <n> --json files,mergeable,statusCheckRollup` で実査する（#617 のときエージェントは「2ファイル」と報告したが実体は21ファイルだった）。作業ツリーが汚れていて checkout できない場合は `git worktree add` で別ディレクトリに切らせる（他セッションの未コミット変更を壊さない）。

CI が赤いときは、まず `gh run list --workflow <name> --branch main` で**main 自体が既に赤くないか**を先に見る。main が先に赤ければ自分の変更のせいではない。

関連: [[feedback_handoff_regret_root_cause_every_time]] [[feedback_concurrent_sessions_share_worktree]]
