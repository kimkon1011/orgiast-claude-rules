---
name: project-codex-do-fallback-unrelated-output-and-pr-merge-worktree-error
description: codex-do の cheap-code:deepseek 落下時に無関係な出力＋途中リベースが残る／pr-merge の「main is already used by worktree」はマージ自体は成功している（2026-11-07）
metadata:
  node_type: memory
  type: project
  originSessionId: 5d564572-9a1a-4b4a-9dff-d7037ee255e7
  modified: 2026-11-07T00:44:45.575Z
---

2026-11-07 実測（VS Code 2窓問題の PR #1672 対応中）:

- codex-do が Codex クールダウンで fallback（deepseek → cheap-code:deepseek → gemini-cli）に落ちると、各 120〜250 秒で打ち切られ exit 124 になるが、**gemini-cli は打ち切り前に実装・コミットまで済ませていることがある**。exit 124 でも作業ツリーの git log / status とテストを必ず確認する。
- cheap-code:deepseek に「PR 作成＋競合時 rebase」を頼んだら、無関係な出力（build-each-day ループの報告）を返し、**作業ツリーに interactive rebase を競合状態のまま残した**（exit 0）。squash マージ済みの土台 PR のコミットまで載せ直そうとしたのが原因。直し方: `git rebase --abort` → `git rebase --onto <origin/main> <土台PRの最終commit>` で自分のコミットだけ載せ直す。
- `tools/pr-merge.mjs` が `failed to run git: fatal: 'main' is already used by worktree at ...` で exit 1 になっても、**GitHub 側のマージは成功している**（ローカルの main 切替だけ失敗）。`gh pr view <n> --json state,mergedAt` で読み戻して判定する。
- `enable-auto-merge` ジョブが SUCCESS でも autoMergeRequest は null のことがある。CI 全緑で CLEAN なら pr-merge で着地させる。

**Why:** exit code だけで成否判断すると、済んだ作業をやり直す／競合を放置する／マージ済みを未完と誤報告する。
**How to apply:** 委譲・マージの結果は終了コードでなく、作業ツリー状態と GitHub の読み戻しで判定する。関連 [[project-automerge-label-removal-does-not-disable-automerge]]
