---
name: feedback_vercel_env_pull_hides_values
description: vercel env pull は暗号化された値を返さない（変数名だけ・値は空）。既存の秘匿値はローカルかサービス自身のAPIから取る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4d2912b2-19de-4dfd-98ae-d903cebf1f3c
  modified: 2026-08-30T11:17:53.374Z
  count: 2
---

**`vercel env pull` は暗号化された環境変数の「値」を返さない。** 変数名は書き出されるが値は空になる。だから「Vercel から現在の秘匿値を読んで加工して書き戻す」という設計は成立しない。

**2026-08-30 追認: 全部が空になるのではなく変数ごとに違う。** 同じ pull で `DATABASE_URL`(154字) と
`GCP_SERVICE_ACCOUNT_BASE64`(3188字) は値が入ったのに、`RECEIPT_DRIVE_FOLDER_ID` `GOOGLE_IMPERSONATE_SUBJECT`
`NOTEBOOKLM_FOLDER_ID` は**長さ0**だった（自分が `vercel env add` した直後の値ですら空で返る）。
「一部が取れたから全部取れている」と思い込むと、アプリの「未設定です」エラーをコードのバグと誤診する。
**pull した値は使う前に長さを確認する。** 秘匿値でないもの（フォルダID・メールアドレス等）は
自分が設定した値を検証スクリプトに直接書けばよい。

[REDACTED]

**How to apply:**
[REDACTED]
- 「一覧に名前がある＝値も取れる」と思い込まない。`vercel env ls` が `Encrypted` と表示するものは pull でも中身が来ない
[REDACTED]
- 詰まったら**推測でパーサーを直す前に「何が読めたか」を出す診断を足す**。名前だけ出して値を出さない形なら安全に原因が絞れる

[REDACTED]

## 索引の要約
- 変数名だけ・値は空。既存秘匿値はローカル.envから取る。書き戻しは既存値マージ必須
