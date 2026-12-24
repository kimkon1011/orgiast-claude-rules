---
name: feedback_workflow_scope_deadlock_switch_account
description: workflowスコープ不足で詰んだら、アカウント復旧より「workflowスコープを既に持つ別アカウントに置き換える」方が速い。登録メールは公開リポのコミットauthorから特定できる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b3103252-c6b4-46bd-9e9d-20f109390887
  modified: 2026-08-28T11:03:18.407Z
---

GitHub の PAT に `workflow` スコープが無く `.github/workflows/*.yml` を push できない時、**ログイン情報不明のアカウントを復旧しようとする前に、既に `workflow` スコープを持つ手元のアカウントに置き場所を移せないか先に確認する**。`gh auth status` はスコープを表示するので1コマンドで判明する。

**Why:** 2026-08-28、マキモノX自動投稿が `seisaku-team-org` の PAT（repo のみ）で post.yml を push できず、しかもログイン情報不明＋2FA壁でブロックされていた。しかし kim の `kimkon1011` は最初から `repo`+`workflow` を持ち、さらに HANDOFF.md の**元設計自体が kimkon1011 を指定していた**（seisaku-team-org は後のセッションの逸脱）。アカウント復旧（Admin Console でメールリセット→GitHub復旧）は 2FA で行き止まりのリスクがあり、かつ同アカウントを使う他の自動化（GCP/Supabase）に副作用が出る。置き換えは数分で完走した。

**How to apply:**
- 詰んだら順に: ①`gh auth status` でスコープ確認 ②その repo が本当にそのアカウント所有である必要があるか（HANDOFF/設計書を読む）③依存の切り離し可否を確認（例: poster.py は tweepy+X APIのみで他リポ非依存だったので poster だけ移せた）
- **GitHubアカウントの登録メールは、公開リポのコミット author から特定できる**: `gh api repos/OWNER/REPO/commits --jq '.[].commit.author.email' | sort -u`。`gh api users/OWNER` の `email` は null でも取れる。orgiast.jp ドメインなら kim が super admin なので復旧の足がかりになる
- private リポで cron を動かす前に、同アカウントの既存 private cron が実際に回っているか `gh run list` で実測する（[[feedback_gha_billing_block_kills_private_cron]] の予算ブロックを踏んでいないかの確認）
- 関連: [[feedback_account_ownership_per_resource]] / [[project_makimono_sns]]

## 索引の要約
- 登録メールは公開リポのコミットauthorから判明
