---
count: 2
name: account-ownership-per-resource
description: プロジェクト立ち上げ時、リソース種別ごとに「どの Google/Vercel/GitHub アカウントで作るか」を最初に決めて統一する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
---

新規 orgiast プロジェクトのリソース作成時、**作業を始める前に「どのアカウントを使うか」を必ず確認・宣言する**。
途中で誤ったアカウントで作ってしまった場合は、co-owner 追加で recover する。

**Why**: 2026-05-28、aujust-sales-automation セッションで 管理者@orgiast.jp のアカウントで GCP プロジェクトを作ってしまったが、本来は seisaku-team@orgiast.jp(チーム共有アカウント)で作るべきだった。user から「管理者 でやっちゃったけれど seisaku-team でやらないといけなかったよね」と指摘。

**How to apply**:

## デフォルトのアカウント割り当て(オージャスト共通)

| リソース種別 | 推奨アカウント | 理由 |
|---|---|---|
| **GCP プロジェクト**(SA・OAuth client) | `seisaku-team@orgiast.jp` | チームで共有運用するため、属人化を避ける |
| **Supabase プロジェクト** | `seisaku-team@orgiast.jp` | 同上 |
| **Vercel プロジェクト** | チーム team or `seisaku-team@orgiast.jp` 個人 | デプロイ通知・env 管理をチームで共有 |
| **GitHub repo** | `kimkon1011`(個人, 既存)or `seisaku-team-org` | 既存パターンが kimkon1011 owner + seisaku-team-org collaborator |
| **Anthropic API key** | チームの共通請求アカウント(`管理者@orgiast.jp` の Console org)| 請求集約のため固定 |
| **ChatWork API token** | `seisaku-team@orgiast.jp` | チーム共有受信のため |
| **LINE 公式アカウント** | `seisaku-team@orgiast.jp`(or 担当チーム共有) | 同上 |
| **Discord Webhook** | 担当者個人 | 個別通知のため per-user |
| **Workspace 管理者操作**(Admin Console) | `管理者@orgiast.jp` のみ可能 | super admin は管理者 |

## プロジェクト立ち上げ時の必須宣言

```
[新規プロジェクト着手時、最初の応答で必ず明示]
  「以下のアカウントで作成します(変更あれば指示してください):
    GCP project: seisaku-team@orgiast.jp
    Supabase: seisaku-team@orgiast.jp
    Vercel: ...
    GitHub: ...
   」
  → user 確認 → 着手
```

## 既に間違えたアカウントで作ってしまった時の recover

- **GCP プロジェクト**: 正しいアカウントを Owner として IAM 追加 → 既存 owner はそのまま残してOK(後で削除も可)
  - 直リンク: `https://console.cloud.google.com/iam-admin/iam?project=<PROJECT_ID>`
  - 「+ ADD」→ メアド + Role: Owner → SAVE
- **Supabase プロジェクト**: 正しいアカウントを Organization Member 追加
  - https://supabase.com/dashboard/org/<slug>/team
- **Vercel プロジェクト**: 個人 Hobby はメンバー追加に Pro plan が必要。Pro 未導入なら個人 owner のまま運用。
- **GitHub repo**: Settings → Collaborators で追加

## 関連
- [[feedback_max_automation_minimum_handoff]]
