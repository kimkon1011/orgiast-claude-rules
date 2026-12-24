---
status: PROMOTE
count: 4
name: feedback-fork-pr-cannot-automerge
description: 【2026-10-25 更新】cr568 は 2026-10-23 から orgiast-claude-rules に push:true。cr568 の PR は cr-PC の自動セッションが10〜15分で自動マージする。管理者 にマージを頼まない（merge-handoff-gate）。以下の push:false 記録は 10/17〜10/23 の旧状態
metadata:
  node_type: memory
  type: feedback
  originSessionId: 54dcc6da-1064-43d2-97ae-8916b543471c
  modified: 2026-10-25T00:53:25.174Z
---

## ⚡ 2026-10-25 現状（これが正）
- `gh api repos/kimkon1011/orgiast-claude-rules --jq .permissions` = push:true / triage:true（10/23 07:52Z に溜まっていた fork PR 約10本が cr568 名義で一括マージされた＝この頃に付与）
- 以後の cr568 PR（#1033〜#1106）は mergedBy=cr568 で作成から10〜15分以内にマージ。kimkon1011 の PR は app/github-actions（auto-merge.yml）
- **管理者 に「マージして」と頼まない**。必要なら自分で `gh pr view <N> --json state` → OPEN なら `gh pr merge <N> --squash --auto`。2026-10-25 cr 指摘「マージを頼まれたものはほぼ全て既にマージ済み」。gate は merge-handoff-gate（PR 提出済み）。[[feedback-permission-on-one-path-is-not-cannot]]

## 旧状態の記録
2026-10-17 実測。自動セッションの固定規約は「PR を作ったら `gh pr edit <N> --add-label automerge` を付け、
CI 緑で自動 squash マージされるのでポーリング不要」と言うが、**cr-PC からは成立しない**。

- `gh pr edit 826 --add-label automerge` → `GraphQL: cr568 does not have the correct permissions to execute AddLabelsToLabelable`
- `gh api repos/kimkon1011/orgiast-claude-rules --jq .permissions` = `{"pull":true,"push":false}`
  （`gh pr merge --squash` も `MergePullRequest` 権限なしで失敗する）
- `.github/workflows/auto-merge.yml` は `head_repo != GITHUB_REPOSITORY`（＝fork）を **eligible=false** にする。
  よってラベルが付いても fork 枝の PR は**永久に自動マージされない**（`docs/pr-merge-eligibility-route.md` に既記載・不具合ではない）
- 実測の滞留（2026-10-17-11 更新）: `node tools/pr-merge-eligibility.mjs --repo kimkon1011/orgiast-claude-rules` →
  `open 36 件: ineligible_fork=27 / missing_label=4 / ineligible_draft=2 / ineligible_author=2 / manual_merge_required=1`。
  検出器の恒久修正 PR #816・rules の #811・codex レーンの #766 もこの中で止まっている
- **REST のマージ経路も塞がっている**（2026-10-17-11 実測）:
  `gh api -X PUT repos/kimkon1011/orgiast-claude-rules/pulls/811/merge -f merge_method=squash` → `{"status":"404","message":"Not Found"}`。
  route doc が「手動マージの REST 経路」として載せているコマンドも `push:false` では通らない

**恒久策は「collaborator 付与」しかない（ワークフロー緩和では解けない）** — 2026-10-17-11 実測。
- fork 27件のうち `automerge` ラベルは **0件**（CLEAN 15件）。よって
  「ワークフローを fork に開放すると 27 件が一斉に自動マージされる」という**懸念は実測で不成立**
  （auto-merge.yml は最終条件でラベルを必須にするため）。
- それでも **auto-merge.yml の緩和では解決しない**。fork アカウントは
  (1) `head.repo.full_name == GITHUB_REPOSITORY` と (2) 作者が collaborator（`collaborators/<author>/permission`）の
  **両方**で eligible=false になり、さらに (4) ラベル付与自体も `push:false` では実行できない。
  → 1・2・4 を同時に解けるのは **dev アカウントを collaborator に付与すること**だけ。
- `docs/pr-flow-canonical-branch.md` は「nishiOrgiast は 2026-09-25 実測で write を持つ」と記録。
  cr568 は `collaborators/cr568/permission` の応答から **collaborator ではない**と判定される（本PCからの一括照会は 403 で未確認）。

**Why:** 「ラベルを付けて緑を待つ」を信じると、記録・修正が main に載らないまま「完了」と報告してしまう
（今回の handoff-audit 検証記録と #816 がその実例）。cr-PC の成果物は **base 枝へ載せ替えるか人手マージ**が要る。
**How to apply:** auto-session で PR を作ったら、まず `gh api repos/<base> --jq .permissions` を見る。
`push:false` なら automerge ラベル操作は**試さずに飛ばし**、完了報告の「残ったこと」に
「マージ（人手1回）」と書く。`ineligible_fork` の判定は `tools/pr-merge-eligibility.mjs` の実測を使い、
自分で推測しない。**恒久策として auto-merge.yml の緩和を提案しない**（条件1・2・4 が残るため効かない）。
提案するなら「dev アカウントの collaborator 付与（管理者権限＝管理者 の1回）」1本に絞る。
関連 [[project-cr-pc-rules-distribution]]

**2026-10-18 管理者 指示「マージもすべてそちらで行って。今後は。」**: cr-PC が出した PR は、CI（必須3チェック）が緑になったら cr-PC 自身がマージする。
管理者 にマージを頼まない。権限付与（cr568 を collaborator・push）は、kimkon1011 で動く 管理者-PC に fleet-mail で依頼済み（mail-1792314496207-b125667c）。
付与されたら `gh api user/repository_invitations` で招待を承認し、以後は `gh pr checks <n> --watch` → `gh pr merge <n> --squash` を自分で行う。
付与前に PR を出したときは、管理者-PC へ fleet-mail で「CI 緑後のマージ」を依頼する（管理者 本人には頼まない）。
**2026-10-19 常駐化**: タスク スケジューラ `orgiast-rules-pr-automerge`（10分ごと）が `~/.claude/tools-local/rules-pr-automerge.mjs` を実行し、招待が来たら承諾・push 権限があれば cr568 の CI 全緑・競合なし PR を squash マージする。ログ `~/.claude/rules-pr-automerge.log`。付与依頼は 10/18（期限切れ）→ 10/19 mail-1792406891102-6ee42425 で再依頼（管理者-PC 既読・未実行）。リポは kimkon1011 の個人所有なので collaborator 追加は kimkon1011 しかできない（seisaku-team-org はマージ可だが追加不可）。

**2026-10-19 実証済みの具体経路**: `node tools/fleet-mail.mjs --send --to 管理者-PC --kind prompt --exec codex --body-file <依頼文> --why "..."` で本文に `gh pr merge <n> --repo kimkon1011/orgiast-claude-rules --squash` を書けば、管理者-PC の codex が数分で実行する（PR #852: 16:32:36Z 送信 → 16:34:56Z MERGED）。`--wait 210` は「未返信」で exit 2 になるが、マージ自体は完了していることがあるので、待ち切った後は必ず `gh pr view <n> --json state,merged` で実物確認する。`gh workflow run auto-merge.yml -f pr_number=<n>` は **403 Must have admin rights** で不可（workflow_dispatch も write 権限が要る）。

## 索引の要約
- cr568 は push:false・ラベル付与/gh pr merge/REST PUT すべて拒否。滞留 open 36 件中 ineligible_fork=27（うち automerge ラベル 0 件）・恒久策は collaborator 付与のみ（2026-10-17 実測）

- 2026-10-23 追記: fork PR のマージは 管理者-PC へ fleet-mail（--kind note・[作業依頼]）で依頼し、fleet-chase の再送に任せる。user への「GitHub で Squash and merge」代替手順は書かない（handoff 系ゲートで差し戻される・PR #1023 で実例）。

**依頼経路（2026-10-25 改定）**: マージは 管理者-PC へ `fleet-mail --send --to 管理者-PC --kind note`（[作業依頼] 付き）だけで送る。**管理者 への Discord DM は送らない**（10/23 の「DM も同時に送る」は cr 指示で廃止 → [[feedback-管理者-discord-dm-only-actionable]]）。cr にもマージを頼まない。
**2026-10-25 実測**: `gh api repos/kimkon1011/orgiast-claude-rules --jq .permissions` = push:true。cr568 は正本へブランチ push＋`--label automerge` で自分で通せる。
- 10/23 から push:true・cr-PC が10〜15分でマージ・merge-handoff-gate（PR #1120）
