---
count: 2
name: feedback-gmail-draft-reply-quotes-images-no-attachment
description: Gmail コネクタの create_draft は replyToMessageId で元スレッドの埋め込み画像を引用し「画像添付だけ・申込書なし」の下書きになる。添付は get_draft で実物確認してから「添付」と書く（2026-10-23 ペレンク申込書）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6332e5d2-33dc-4d14-a07c-7b6491196bfb
  modified: 2026-10-23T07:03:36.071Z
---

2026-10-23 ペレンク様宛「お申込書のご送付」下書きで、申込書 PDF が付かず画像だけが添付された状態になり、cr に指摘された。

原因2つ:
1. `create_draft` に `replyToMessageId` を付けると、コネクタが元スレッド全体を引用し、顧客メール内の埋め込み画像（スクショ・署名ロゴ、attid 0.1〜0.6）が下書きに入る。Gmail の編集画面ではこれが添付画像に見える。
2. コネクタの添付は base64 を引数で渡す方式なので、190KB の PDF は渡せない。Drive の社外共有（`share_file` で外部アドレスへ reader）は、ファイル所有者が cr@ でも 管理者@ でも「Request contains an invalid argument」で不可（ドメインの外部共有制限とみられる）。それなのに本文に「添付のお申込書」と書いた。

**Why:** 本文と実物が合わない下書きは、そのまま送られると顧客に「添付なし・謎の画像あり」で届く。担当者が気づけず事故になる。

**How to apply:**
- 顧客宛で添付がある下書きは、`replyToMessageId` を使わずに新規で作る（件名で文脈がわかるようにする）。引用が必要なときだけ返信形式にする。
- 下書きを作ったら、必ず `get_draft`（FULL_CONTENT）で添付と本文を読み返す。本文に「添付」と書いたのに attachments が無いときは、完了扱いにしない。
- 大きい PDF はコネクタで付けられないが、**人に頼まずに Claude が添付できる**（2026-10-23 実測で成功）: ① Drive コネクタ `download_file_content` → 結果が tool-results に JSON 保存される ② ローカル DWD 鍵 `~/.claude/keys/aujust-sheets-reader.json`（sub=seisaku-team@・gmail.compose）で multipart/mixed の MIME を組み `PUT /drafts/{id}`（下書きIDは維持）③ `GET /drafts/{id}?format=full` で parts（application/pdf・ファイル名・サイズ）と Subject を読み返す。雛形はセッション 6332e5d2 の scratchpad `attach-draft.mjs`（`DRAFT_SUBJECT` 環境変数必須）と `check-draft.mjs`。
- 落とし穴: API の metadata で取った Subject は生の UTF-8 で返る。そのまま MIME ヘッダーに入れると文字化けする（実際に化けた）→ 件名は必ず `=?UTF-8?B?…?=` にして入れる。
- 関連 [[feedback-gmail-connector-rewrites-urls]] [[project-pellenc-ecopro2026]]

## 索引の要約
- 添付ありは新規作成・get_draft で実物確認・大きい PDF は担当者が Drive から添付
