---
name: fork-pr-stall-three-guards
description: orgiast-claude-rules の fork PR が「CI green なのに永久にマージされない」のは3つの独立した関門。A(Write付与)の前提は既に充足済みで kim の Settings 作業はゼロ。Claude が kim 認証で --auto を打てば解消する
metadata:
  node_type: memory
  type: feedback
  originSessionId: a0cc67fa-915e-44dc-bbdc-967dd48683c1
  modified: 2026-09-25T18:21:29.128Z
---

# fork PR 停滞の真因は3つの独立した関門（2026-09-26 実測）

`orgiast-claude-rules` で fork PR が CI 全 green でも OPEN のまま残る。原因は
「権限不足」ではなく、次の3つが**独立に**効いている（1つ解消しても止まる）:

1. **fork guard**: `.github/workflows/auto-merge.yml` が
   `if [[ "$head_repo" != "$GITHUB_REPOSITORY" || "$draft" == "true" ]]` で `eligible=false`。
   コメントに「fork の token や第三者コードに書き込み権限を渡さないため」と明記＝意図的な安全弁。
   イベント `pull_request` では fork の GITHUB_TOKEN が read-only なので、
   そもそも `gh pr merge --auto` を打てない（対象にするには `pull_request_target` が必要＝安全弁の解除）。
2. **automerge ラベル欠落**: `.labels | any(.name == "automerge")` が無いと eligible=false。
   fork 側の作者はラベルを付け忘れる（nishi/cr568 の PR は全部ラベル無しだった）。
3. **初回コントリビュータ承認待ち**: fork PR の workflow が `action_required` で止まり、
   required checks が永久に未報告 → `mergeable_state=blocked` で固定される。

**既に充足済みなので kim の作業は不要**（2026-09-26 実測）:
- `nishiOrgiast` は collaborator **write** 権限を保持済み
- main の branch protection: required checks = `test`, `test-posix`（reviews は null）
- repo: `allow_auto_merge=true`, `delete_branch_on_merge=true`

**How to apply:**
- 「nishi に Write を渡すか（案A）」で kim の返事を待たない。**既に Write がある**ので問い自体が不要。
  次セッションに判断待ちとして送らない（同じ確認を繰り返すループになる）。
- 停滞した fork PR は Claude が kim の gh 認証で直接
  `gh pr merge <n> --repo kimkon1011/orgiast-claude-rules --auto --squash` を実行して解消する
  （`.github/workflows/*` を含まない・CI green・非破壊を確認した上で）。
- `mergeable_state=blocked` かつ `gh pr checks` が「no checks reported」なら、
  `gh api repos/{repo}/actions/runs?status=action_required` で承認待ち run を探し
  `gh api -X POST .../actions/runs/<id>/approve` で起動する（最新 head の run だけでよい）。
- `mergeable_state=dirty` は fork 側ブランチのコンフリクト。**作者本人しか rebase できない**ので
  Claude の作業対象にしない（次セッションに送らない）。
- 案B（fork PR を auto-merge 対象に広げる）は `pull_request_target` が必要で安全弁の解除にあたる。
  kim の明示同意なしに実装しない。[[feedback-no-coercive-distribution-design]]
- 関連: [[feedback_automerge_unsafe_paths_block_workflow_prs]] [[feedback_self_merge_own_prs]]
