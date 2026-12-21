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

**Why:** 2026-08-19、keyserve の共有秘密ローテーションで `vercel env pull` → 解析 → 書き戻し を実装したが `ORGIAST_SHARED_SECRET が取得できません` で3回失敗。診断出力を足したところ **変数名は読めている（`ORGIAST_KEYS_JSON, ORGIAST_SHARED_SECRET, ...`）のに値が空**、ファイル全体が1819文字しかないと判明。パーサーのバグだと2回誤診し、引用符・BOM・JSONエスケープ対応のパーサーまで作って（テストは全ケース合格）それでも直らなかった。原因は仕様。

**How to apply:**
- 既存の秘匿値が必要なときは Vercel から読もうとしない。順に当たる: ①ローカルの `~/.claude/*.env` や `.env.local`（多くの場合そこが原本） ②**そのサービス自身のAPIに認証して問い合わせる**（keyserve は認証すれば配布中の中身を返すので、そこから取得してマージできた） ③どちらも無ければ再発行
- 「一覧に名前がある＝値も取れる」と思い込まない。`vercel env ls` が `Encrypted` と表示するものは pull でも中身が来ない
- **書き戻し系は既存値をマージする**。`ORGIAST_KEYS_JSON` を丸ごと差し替える実装だったが、keyserve から現在値を取ってマージする設計にしたおかげで、別セッションが追加していた `makimono-feedback.env` / `fleet-sheet.env` を消さずに済んだ
- 詰まったら**推測でパーサーを直す前に「何が読めたか」を出す診断を足す**。名前だけ出して値を出さない形なら安全に原因が絞れる

関連: [[feedback_credentials_never_reask_universal]] [[project_orgiast_keyserve]] [[feedback_node_cannot_execfile_cmd_on_windows]]

## 索引の要約
- 変数名だけ・値は空。既存秘匿値はローカル.envから取る。書き戻しは既存値マージ必須
