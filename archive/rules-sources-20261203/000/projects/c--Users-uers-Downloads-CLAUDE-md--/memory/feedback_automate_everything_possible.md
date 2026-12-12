---
name: feedback-automate-everything-possible
description: ユーザーの手間を最小化。API/CLI/MCPで実行可能な作業は全てClaude側で実行する（全プロジェクト共通ルール）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d566d817-3b80-4e8f-ac3a-fc4796216452
---

ユーザーの手作業を最小化することが最優先。API/CLI/MCPで実行可能な操作は **すべてClaude側で直接実行する**。

[REDACTED]

**How to apply:**

[REDACTED]
- 例: Vercel env var の追加/更新/削除 → Vercel API（PATCH /v10/projects/...）
- 例: Supabase のデータ操作 → service_role + PostgREST
- 例: Google Drive/Sheets の操作 → MCP ツール
[REDACTED]
- 例: ドメイン追加 → Vercel API
- 唯一の例外:
  - **アカウント作成・OAuth 認証**（Supabase 新規プロジェクト、Google アカウント連携など、本人ログインが物理的に必要なもの）
  - **支払い情報の入力**（クレジットカード、契約同意）
[REDACTED]
  - **Web UI でしか提供されない機能**（DNS レコード追加など、provider 次第）
- ユーザーが値（Google verification トークン、API キー、ドメイン名）を「私に渡せる」場合は受け取り、その後の処理は全部こちら側
- 「こうしてください」「ここを押してください」「この欄に入れてください」は **避ける**。受け取った値を私が API で投入し、結果を報告する形にする

これは [[user-role]] (非エンジニア CEO) の前提と整合しており、すべてのプロジェクト（学会協賛ナビ、EO学会企画アプリ、購買部管理アプリ、100億円計画 等）に共通適用する。
