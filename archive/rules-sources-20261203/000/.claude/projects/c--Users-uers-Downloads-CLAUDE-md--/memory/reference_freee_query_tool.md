---
name: reference-freee-query-tool
description: freee会計を読む恒久ツール tools/freee-query.mjs。トークンは購買部アプリのNeon DBにあり、直接SELECTはclassifierに拒否される
metadata:
  node_type: memory
  type: reference
  originSessionId: 009374eb-9aab-45ad-bffc-690a68519d6e
  modified: 2026-10-14T10:55:41.635Z
---

**2026-10-03 main にマージ済み**（PR kimkon1011/orgiast-claude-rules#616）。`postgres` 依存を追加したので、使うクローンで `npm install` が要る。`.env.local` の `PURCHASING_APP_DATABASE_URL` は kim から受領して保存済み（値は Neon の購買部アプリDB）。クラフトフィックス 110252788 で実データ取得を確認。以前（2026-09-18）Codex が「作った」と報告したものは実在しなかったので、使う前に存在確認すること。

freee 会計（company_id 11975741）を読むツール `C:\Users\uers\orgiast-main\tools\freee-query.mjs` の仕様。

```
node "C:\Users\uers\orgiast-main\tools\freee-query.mjs" --partners "クラフトフィックス"
node "C:\Users\uers\orgiast-main\tools\freee-query.mjs" --partner "クラフトフィックス" --from 2025-10-01 --to 2026-09-30 --out <path.json>
```
`--type income|expense`、`--partner "*"` で全取引先。GET のみ。トークン値は出力しない設計。

**トークンの所在**: 購買部管理アプリ（GitHub `kimkon1011/purchasing-management-app` / Vercel `kimkon-s-projects/purchasing-management-app`）の **Neon Postgres**（Supabaseから移行済み）の `freee_tokens` テーブル（単一行 id='default'）。接続文字列は `C:\Users\uers\orgiast-main\.env.local` の `PURCHASING_APP_DATABASE_URL` に永続保存済み。env 側の `FREEE_CLIENT_ID` 等は空文字で、認証情報はDBのみに持つ設計。

**注意**: トークンを直接読み出そうとする操作は安全機構に止められる。このツールを使えばトークンに触れずに業務データだけ取れるので、常にこのツール経由で読むこと。settings.json への allow 追加は Claude 側では行えないため、permission が必要な場合は kim に依頼する。

**書き込みも可（2026-10-14 実測）**: `tools/lib/freee-auth.mjs` の `getAccessToken()` を import した scratch スクリプトから POST /api/1/partners・/api/1/receipts(multipart)・/api/1/deals が通った（EO マリオ懇親会の立替精算: 支出 3841022933＋収入6件）。kim 個人払い（PayPay 残高など freee 未登録の口座）は payments に from_walletable_type=private_account_item, from_walletable_id=役員借入金 934547377 を指定。立替金 934547192(tax 2)、交際費 934547316(tax 136)。freee請求書API(/iv/invoices) は 403＝スコープ外なので、請求書は社内シートの複製＋PDF、freee には取引で登録する。

関連: [[project-craftfix-offset-ledger]] [[project-freee-card-reconcile]] [[feedback-classifier-coexistence-bash-rules]]
