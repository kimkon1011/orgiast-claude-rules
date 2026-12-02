---
name: feedback-shared-config-merge
description: 共有 config (DwD/IAM/DNS/Secrets/SaaS) を user に変更依頼する前に必ず既存を確認
metadata:
  type: feedback
---

# 共有 config を変更する手順を user に渡す前に 「既存があるか」 を必ず確認

**ルール**: Workspace DwD / GCP IAM / GitHub Secrets / Vercel env / Drive 共有 / DNS / Slack/Discord 連携 / Supabase RLS policy 等、 複数機能が共有するリソースを変更する手順を user に依頼する前に、 **必ず既存エントリの有無と内容を確認** する。

**Why**:
- 2026-06-23 aujust-sales-automation の DwD 追加で、 SA `aujust-sheets-reader@...` が drivecopy 用に既に登録済みだったのに事前確認せず手順を出した → user が dialog で 「すでに存在します」 警告に遭遇 → 「これは？」 と確認往復発生
- 上書きトグルを ON にすると 既存 scope (drivecopy の gmail.compose) が silent break される破壊力
- Claude 側の事前確認漏れが原因。 §1.5.2 (触らない項目明示) と並ぶ user 手順の品質ルール。

**How to apply**:

1. **API で先に取得**: GitHub Secrets `gh secret list`、 Vercel env `vercel env ls`、 Drive 共有 `permissions.list`、 Supabase `pg_policies`、 GCP IAM `gcloud projects get-iam-policy`、 等
2. **API が無い領域** (Workspace DwD など) は user に **先に既存状態スクショを依頼**
3. **冒頭に 「既存がある場合は上書き禁止 / merge」 を明示**
4. **scope/policy の APPEND は merge 後の完全リストを Claude が作成**。 user に丸投げしない
5. **「上書き」 系 UI トグルは §1.5.2 の 触らない項目 に列挙**

**事前確認必須の操作リスト**:
- Workspace Domain-wide Delegation
- GCP IAM Role binding
- GitHub repo Secrets
- Vercel env var
- Drive ファイル/フォルダ共有
- Cloudflare/Route53 DNS レコード
- Slack/Discord 連携設定

**Related**:
- [[feedback-user-handoff-step-detail]] §1.5.2 触らない項目 + 完了判定 (本ルールと一対)
- [[feedback-action-url-always]] §1.5.1 直リンク URL
- ONBOARDING.md §1.5.3 で詳細版
