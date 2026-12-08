---
count: 2
name: feedback-check-existing-resources-first
description: 既に存在するリソース(SA / GCP project / Vercel project / Supabase project / GitHub repo / Drive folder / Sheet / Form 等)の作業を user に再依頼しない。着手前に必ず一覧取得して既存を確認、既存があれば流用。2026-06-24 追加
metadata:
  type: feedback
---

# 既存リソースの再作成・再作業を user に振らない（絶対ルール、2026-06-24）

「○○を新規作成してください」と user に依頼する **前に必ず**、既存の同等リソースを CLI/API で一覧取得して、既存があれば流用する。既に作成済みのものを「もう一度作って」と振るのは user の手間を二度かける典型違反。

**Why:**
2026-06-24 EOラーニング企画アプリで、Sheets API 用サービスアカウントを「GCP Console で新規作成してください」と user に依頼 → user スクリーンショット指摘「**既に作ってない？**」 → `aujust-sales-automation` project に `eo-learning-sheets-reader@...iam.gserviceaccount.com` が既に存在していた。さらに user 「**今後はすでに作っているものの作業をこちらに振らないように徹底してルール化して**」と明示要望。

過去にも同類の事故が散見されたが汎用ルールとして明文化されていなかった。

**How to apply:**

## 着手前の必須確認手順（リソース種別ごと）

### GCP

```bash
# Service Accounts
gcloud iam service-accounts list --project=<PROJECT_ID>

# GCS Buckets
gcloud storage buckets list --project=<PROJECT_ID>

# Cloud Run Services
gcloud run services list --project=<PROJECT_ID>

# GCP Projects 自体
gcloud projects list
```

### Vercel

```bash
vercel projects ls
vercel env ls <env>   # 既存 env 変数を確認、上書き禁止 unless 古い
```

### Supabase

```bash
# プロジェクト一覧（手元の dashboard URL があれば）
# 接続情報は .env.local / 過去 transcript grep を先に
```

### GitHub

```bash
gh repo list <owner>          # 既存リポジトリ
gh secret list --repo <repo>  # 既存 secrets
gh workflow list --repo <repo>
```

### Google Drive / Sheets / Forms

```
Drive MCP search_files で title contains '<想定名>' を先に試す。
get_file_metadata で既知 ID の存在確認も先に。
```

### Discord

```
Discord MCP list_channels / list_guilds / search_members で既存を確認してから作成依頼。
```

## やってはいけない（NG リスト）

- 「○○ を新規作成してください」を、既存一覧確認なしで提示
- 「念のためもう 1 つ作りましょう」（重複リソースは管理コスト増）
- 過去 memory に書いてある名前のリソースを「初めて作る前提」で依頼
  - 例: memory に「orgiast-weekly-bot@orgiast-100oku-analytics.iam.gserviceaccount.com」とあるのに、別の SA を新規作成依頼する
- スクリーンショットで既存リソースが見えているのに「作成手順」を案内する

## OK パターン

- 「既に `eo-learning-sheets-reader@...` が存在することを確認しました（gcloud iam service-accounts list で表示）。これに key を 1 つ発行してください」
- 「既存 Sheet `1YaQc...` を流用します（マニュアル兼企画管理スプレッドシートと同一）。新規作成は不要」

## 関連

- [[feedback-credentials-never-reask-universal]] — credentials も同じ精神
- [[feedback-never-handoff-doable-work]] — 直接できる作業は振らない
- [[feedback-max-automation-minimum-handoff]] — 手作業依頼前の必須チェック 5 ステップに「既存リソース確認」を追加すべき

詳細 ONBOARDING.md §1.1.4 を参照。
