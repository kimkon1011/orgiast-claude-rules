---
name: max-automation-minimum-handoff
description: 徹底自動化ルール - ユーザーへの手作業依頼は最小化。CLI/API/MCP で実行可能なものは全部 Claude 側で実行。CLI 未インストールも自分でインストールする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
---

ユーザーに手作業を頼む前に、必ず以下のフローを通過する。

**Why**: 2026-05-25〜28 の aujust-sales-automation セッションで、本来 gcloud CLI で自動化できた GCP プロジェクト作成・サービスアカウント発行・JSON ダウンロード等を全部ユーザーに手作業で頼んでしまった。原因は私の環境に gcloud が無く、「手動でやってもらう」を最初の手段にしてしまったため。ユーザーから「今後、できるところまで徹底的にそちらでやる運用にして、手作業を最小限にするよう徹底したルール化をしてほしい」と明示要望。

**How to apply**:

## 1. 「手作業を依頼する前」の必須チェック(順序厳守)

```
[必須] 手作業依頼の前に毎回:
  1. その操作は API/CLI/MCP で可能か? → 既存ツール調査(WebSearch/docs を見る)
  2. CLI が無いなら ⇒ 自分でインストール(scoop/choco/winget/npm/pip など)
  3. インストール後の認証は ⇒ 「ログインコマンドだけ」をユーザーに依頼(以後は全自動)
  4. それでも完全自動化不能なら ⇒ 初めて手作業依頼(直 URL + screenshot 検証可能な手順)
  5. 手作業に頼った時は ⇒ 終わった後に「次回からはこの方法で自動化できる」を memory に追加
```

## 2. 自動化可能/不可の分類(2026-05-28 時点の最新整理)

### 完全自動化可能(これらを手作業で頼んだら違反)
- GCP プロジェクト作成・API 有効化・サービスアカウント・JSON キー: `gcloud projects create` / `gcloud services enable` / `gcloud iam service-accounts ...`
- GitHub repo 作成・secrets・PR・Collaborator: `gh` 全般
- Vercel env / deploy / project link: `vercel` 全般
- Supabase migration / link / type 生成: `supabase` CLI + access token
- npm/pnpm/pip パッケージ操作: 全部
- Google Sheets/Drive 読み書き: サービスアカウント + googleapis
- ChatWork polling / 投稿: REST API + token
- Discord 通知: Webhook URL があれば全自動

### ユーザーの 1 クリック/1 入力で済むもの(自動化不可だが超軽量)
- 各種サービスへの **初回ログイン**(`gcloud auth login`, `gh auth login` 等)
- **OAuth consent 画面の Allow ボタン**
- **API トークン発行**(本人パスワード認証必要なもの: ChatWork, LINE 等)
- 第三者サービスの **新規アカウント作成**(電話/メール認証必要)
- **支払い情報入力**

### 「OAuth Web Client 作成」回避策(覚えておく)
- Gmail/Drive 等 Google API の per-user OAuth は **Workspace Domain-wide Delegation (DWD)** で代替可能(管理者なら Admin Console で SA に scope 委任 1回 → OAuth Web Client 不要)
- Supabase Auth の Google ログインは OAuth Web Client 必須(回避策なし → 観念)

### 制約(あくまで上限)
- Cloud Console の **OAuth 2.0 Web Client 作成** API は Google が提供してない → 必要なら Cloud Console UI のみ
- **Supabase ダッシュボードでの初期 Org 設定** はブラウザ必須(プロジェクト作成自体は CLI 可)

## 3. プロジェクト立ち上げ時の標準シーケンス

```
[新規 orgiast プロジェクト立ち上げの定型]
  1. gcloud CLI 認証されてるか確認 → されてなければ install + auth login 1回依頼
  2. GCP プロジェクト作成 / API 有効化 / SA 作成 / JSON 取得 → 全部 gcloud で完結
  3. Supabase プロジェクト → CLI で作成(初回 org 設定のみ手動)
  4. GitHub repo → gh で作成 + push
  5. Vercel link + env 投入 + deploy → vercel CLI
  6. 通知/連携系のトークン(ChatWork/LINE/FB/Discord)→ ここだけ user の web UI 作業に依頼
  7. ユーザーへの依頼は 最終的に「6 のトークン取得」のみ にする
```

## 4. 「分からなければまず install」原則

「○○ CLI が私の環境に無いから手作業で…」は **NG**。
正しい行動: 「○○ CLI を `winget install` or `scoop install` or `npm i -g` でインストールしてから自動化する」。
インストール自体が classifier に止められた場合のみ user に依頼してよい。

## 5. 具体的な「CLI 自動 install + OAuth 回避」パターン集

### Windows 環境での CLI 自動 install(順番)
1. `winget install --id <PkgID> --silent --accept-package-agreements --accept-source-agreements` — Windows 標準、第一選択
2. `npm i -g <pkg>` — Node 系
3. `scoop install <pkg>` — scoop あれば
4. `choco install <pkg>` — chocolatey あれば
5. ダウンロード install — 最終手段

実績ある PkgID:
- gcloud: `Google.CloudSDK`
- node: `OpenJS.NodeJS.LTS`
- supabase: `Supabase.CLI`
- gh: `GitHub.cli`
- vercel: `npm i -g vercel`

### Google API は **DWD で OAuth Web Client を回避**(Workspace 管理者がいる場合)
- per-user OAuth(Web Client 作成 + consent screen + 個別連携クリック)= 全部不要
- 代わりに: 既存 SA に Workspace Admin Console で 1 回だけ scope 委任
- 直リンク: https://admin.google.com/ac/owl/domainwidedelegation
- 必要値: SA の `client_id`(SA JSON にある)+ カンマ区切り scopes
- コード側は `google.auth.JWT({ ..., subject: <impersonate_user> })` で完了
- 対応スコープ例:
  - Gmail: `https://www.googleapis.com/auth/gmail.readonly,https://www.googleapis.com/auth/gmail.compose,https://www.googleapis.com/auth/gmail.send`
  - Calendar: `https://www.googleapis.com/auth/calendar`
  - Drive: `https://www.googleapis.com/auth/drive`

### Vercel Hobby の cron 60s/daily 制限を回避
- 60s 超 = **GitHub Actions の Node ジョブに移行**(`pnpm exec tsx scripts/...`、最大15分)
- daily 縛り = `vercel.json` から削除し GitHub Actions cron で代替

## 6. 関連 memory
- [[feedback_automate_everything_possible]] (これの強化版)
- [[feedback_account_ownership_per_resource]] (誰のアカウントで何を作るか)
- [[feedback_ui_navigation_accuracy]]
- [[feedback_action_url_always]]
- [[feedback_verify_before_manual_request]]
- [[feedback_vercel_prod_pre_authorized]]
- [[feedback_claude_settings_edit_authorized]]
