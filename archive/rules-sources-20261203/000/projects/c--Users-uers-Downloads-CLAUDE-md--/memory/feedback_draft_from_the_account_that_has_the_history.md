---
name: feedback-draft-from-the-account-that-has-the-history
description: メール下書きは「相手との過去のやり取りがあるアカウント」で作る。Yahoo も IMAP APPEND で下書きを作れる（読み取り専用と決めつけない）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e935bf27-d127-42fe-8d89-7106ee0bed25
  modified: 2026-11-04T11:12:18.955Z
---

メールの下書きを作る前に、**相手との過去のやり取りがどのアカウントにあるかを両方とも直接検索してから**送信元を決める。読み取りができているアカウントは、書き込み（下書き作成）も試す。

**Why:** 2026-10-10、司法書士への相談メールで、REAX司法書士法人の下書きを Gmail (kim@orgiast.jp) に作った。だが REAX との過去のやり取りは全部 Yahoo (kimkon1011@yahoo.co.jp) にあり、Gmail から出すと相手に「誰？」と思われる。逆に田端先生(紀州法務綜合 `shihou-k@touki-ubf.com`)は Gmail 側にしか履歴がなかった（Yahoo を「田端」「紀州」で全文検索して0件、Gmail API で2件実在を確認）。両方を照会して初めて正しい振り分けが決まった。「Yahoo は IMAP で読めるだけ」と暗黙に決めつけ、`APPEND` を一度も叩いていなかったことが根因。

**How to apply:**
- 下書きを作る前に、**候補アカウント全部**で相手名・ドメインを全文検索する。片方だけ見て決めない
- 「このアカウントは読み取りだけ」と推測しない。`APPEND` を1回叩いて確かめる（[[feedback-prove-necessity-before-asking-user]]）
- Yahoo IMAP で下書きを作る形（実測で通ったもの）:
  - フォルダは `Draft`（`LIST "" "*"` で `\Drafts` フラグ付き）
  - `APPEND "Draft" (\Draft) {N}` → サーバの `+` を待つ → 本文 → CRLF
  - **本文の末尾に CRLF を含めた上で、さらに後置 CRLF を送る**。これが無いと `BAD [CLIENTBUG]`
  - `LITERAL+`（`{N+}`）は CAPABILITY に出ていても **APPEND では通らない**（`CLIENTBUG APPEND Command arguments invalid`）。同期リテラルを使う
  - 成否は `APPENDUID` で判断し、必ず `SELECT` → `SEARCH` → `FETCH HEADER` で read-back する
- **Gmail API の `viewUrl`（`#all?compose=thread-f:…`）はそのまま渡しても下書きが開かない**。実測で空の新規作成画面になった。kim に渡すときは `https://mail.google.com/mail/u/0/?authuser=kim@orgiast.jp#drafts`（下書きフォルダ）＋ 件名を併記する（[[feedback-file-reference-always-link]]）
- 送信は禁止（下書きまで）。外部宛の下書きは本文と件名をチャットにも併記する
- **下書きを作った時点で完了にしない。次のセッションで「送信済みか／返信が来ているか」を必ず直接照会する。** 2026-11-04 実害: 司法書士 REAX へ 2026-10-10 に送信し 10-13 に回答が届いていたのに、誰も照会せず **22日間案件が止まった**（報酬10万 vs 13万の比較も対象地の特定も停止）。請求書は `invoice-payment-chase` が入金まで追うのに、士業・工事業者・行政とのやり取りには追跡が無かった。機械化として `tools/outbound-reply-chase.mjs`（Sent を走査し N日返信が無いものを一覧化、1件でもあれば exit 1）を作成
