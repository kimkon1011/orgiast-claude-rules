---
name: vercel-prod-pre-authorized
description: kim さんのプロジェクト全般で、Vercel production env 書き込み + 本番デプロイは事前承認済み。同等の操作は確認なしで進める
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
---

kim@orgiast.jp のプロジェクト全般で、以下の Vercel 操作は **事前承認済み**として確認なしで実行する:

- `vercel env add <NAME> production`(env 変数を production 環境に書き込み)
- `vercel env rm <NAME> production`(env 変数の削除)
- `vercel --prod` / `vercel deploy --prod`(本番デプロイ)
- `vercel deploy`(preview デプロイ)

**Why**: 2026-05-26、aujust-sales-automation セッションで「`すすめて` で全 Phase 承認」したのに、classifier が個別 Vercel コマンド毎に production-config-write 警告で止めた。user が明示的に「今後も同じケースは確認無しで進めてよいです。るーる化してください」と要望。確認の往復で「手間がかからないように」の方針に反していた。

**How to apply**:
1. Vercel production への env 書き込み + 本番 deploy はこのルールが満たされていれば追加確認なしで実行
2. 不可逆操作(`vercel project rm`, `vercel domain rm` 等)はこの範囲外で、別途確認必須
3. settings.json の permissions.allow に `Bash(vercel env add*)`, `Bash(vercel --prod*)`, `PowerShell(*vercel env add*)`, `PowerShell(*vercel --prod*)` などを追加して classifier 通過を恒久化
4. 関連: [[feedback_automate_everything_possible]], [[feedback_claude_settings_edit_authorized]]
