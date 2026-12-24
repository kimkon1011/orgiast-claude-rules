---
count: 2
name: feedback-booth-mail-cc-shirakawa
description: ブース案件の顧客宛メールは必ず CC に shirakawa.e@orgiast.jp を入れ、岩本 r96490955@gmail.com・竹市 tunagi5671@gmail.com は外す（管理者 2026-10-26）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6332e5d2-33dc-4d14-a07c-7b6491196bfb
  modified: 2026-10-27T11:44:12.292Z
---

ブース案件（Reブース・展示会ブース施工）の顧客宛メール・下書きは、**CC に白川さん（shirakawa.e@orgiast.jp）を必ず入れる**。白川さんが自分の受信箱で見られるようにするため。
**岩本さん（r96490955@gmail.com）と竹市さん（tunagi5671@gmail.com）の個人 Gmail は CC から外す**（過去スレッドに残っていても、返信時に引き継がない）。

**Why:** 2026-10-26 白川さんが Discord で「cc の2件まだ入れときますか？白川の受信BOXでも見れるよう入れたい」と確認し、管理者 が「ブースの案件は今後全て白川さんのアドレスを入れて。岩本と竹市は外して良い」と指示。百瀬休職で白川さんがブース案件の担当になったため。
**How to apply:** 顧客宛の下書きを作る・差し替えるときに Cc を確認する。添付付きの下書きの Cc だけ直すときは、コネクタの update_draft（添付が消える）ではなく、raw を取り出して Cc 行だけ差し替える（セッション 6332e5d2 の scratchpad `set-cc.mjs`）。**社内宛の既存メール転送は可（管理者 2026-10-26 で全社ルール変更・PR kimkon1011/orgiast-claude-rules#1130）**: `GOOGLE_SA_KEY=~/.claude/keys/aujust-sheets-reader.json node tools/gmail-draft.mjs --forward <messageId> --to <社内宛> --json` → `--send <draftId>`（元メールは .eml で丸ごと添付・X-Orgiast-Forward ヘッダ）。cr-PC は既定の鍵パスが無いので GOOGLE_SA_KEY 必須。転送下書きの送信時は整合性チェックを自動で省く（追補 PR #1132・2026-10-26 マージ済み）。社内宛の新規作成・返信は従来どおり Discord。2026-10-26 にペレンク様の過去メール30通を白川さんへ転送済み（送信済み30・重複なし・残下書き0を照会で確認）。関連 [[project-pellenc-ecopro2026]] [[feedback-gmail-draft-reply-quotes-images-no-attachment]]

**2026-10-27 実測（送信時の衝突）**: `gmail-draft.mjs --send` は、To・Cc・Bcc のどこかに社内アドレスがあると `internal_recipient` で必ず止める（通るのは --forward で作った転送だけ）。そのため白川さんを Cc に入れた顧客宛メールは、Claude からは送れない。手順は次のとおり。(1) Cc は顧客だけにして送る。(2) 送信済み messageId を `--forward <id> --to shirakawa.e@orgiast.jp --body "<一言>"` で転送下書きにする。(3) その下書きを `--send` する（整合チェックは skipped_forward）。電子航法研究所 10/27 で実施した。人が Gmail 画面から送る場合は、Cc に入れたままでよい。

## 索引の要約
- 管理者 10/26 指示・Cc だけ直すときは raw 差し替え
