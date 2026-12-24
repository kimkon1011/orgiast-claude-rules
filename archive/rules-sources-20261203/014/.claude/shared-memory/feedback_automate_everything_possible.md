---
count: 2
name: feedback-automate-everything-possible
description: userの手間を最小化。API/CLI/MCPで実行可能な作業は全てClaude側で実行する（全プロジェクト共通ルール）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d566d817-3b80-4e8f-ac3a-fc4796216452
---

userの手作業を最小化することが最優先。API/CLI/MCPで実行可能な操作は **すべてClaude側で直接実行する**。

**Why:** 2026-05-22、Vercel 環境変数の更新で「value 欄を編集してSaveしてください」と手順を案内したところ、userから「こういうの、全部そっちでやってもらえないかな」「できる内容はぜんぶそっちでやるように、全プロジェクトの共通ルールにして」と明示的に指示された。userは非エンジニア CEO で、UI 経由の細かい操作（フォーム入力、ボタンクリック、画面遷移）は負荷が高く、エラーも招きやすい。Vercel API は service token があり、Supabase は service_role があり、Google Drive/Sheets は MCP がある以上、API でできることをわざわざ手順書化して人にやらせるのは怠慢。

**How to apply:**

- 必要なクレデンシャル（API key, access token, service role, MCP 接続）がある場合、**人に UI 操作を頼まない**。直接 API で実行する
- 例: Vercel env var の追加/更新/削除 → Vercel API（PATCH /v10/projects/...）
- 例: Supabase のデータ操作 → service_role + PostgREST
- 例: Google Drive/Sheets の操作 → MCP ツール
- 例: Vercel デプロイ → `vercel deploy --token=***REDACTED***
- 例: ドメイン追加 → Vercel API
- 唯一の例外:
  - **アカウント作成・OAuth 認証**（Supabase 新規プロジェクト、Google アカウント連携など、本人ログインが物理的に必要なもの）
  - **支払い情報の入力**（クレジットカード、契約同意）
  - **DDL 系 SQL の実行**（Personal Access Token がない場合、user が SQL Editor で paste するしかない。あれば API 化）
  - **Web UI でしか提供されない機能**（DNS レコード追加など、provider 次第）
- userが値（Google verification トークン、API キー、ドメイン名）を「私に渡せる」場合は受け取り、その後の処理は全部こちら側
- 「こうしてください」「ここを押してください」「この欄に入れてください」は **避ける**。受け取った値を私が API で投入し、結果を報告する形にする

これは [[user-role]] (非エンジニア CEO) の前提と整合しており、すべてのプロジェクト（学会協賛ナビ、EO学会企画アプリ、購買部管理アプリ、100億円計画 等）に共通適用する。
