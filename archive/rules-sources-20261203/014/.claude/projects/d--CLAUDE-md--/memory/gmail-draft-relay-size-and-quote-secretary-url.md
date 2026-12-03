---
name: gmail-draft-relay-size-and-quote-secretary-url
description: 014 で添付付き社外メールを送る手順。2.7MB の PNG は gws 中継で失敗するので JPEG にする。Gmail コネクタの返信下書きは引用に秘書URLが入り送信ゲートで止まるので、gmail-draft --thread-id で引用なしにする（2026-11-19 TangoMuto）
metadata:
  node_type: memory
  type: feedback
  originSessionId: fd960e54-d4e4-45df-a244-a167e3083d13
  modified: 2026-11-19T10:40:35.389Z
---

社外へ添付付きのメールを送るときは、`node tools/gmail-draft.mjs --thread-id <スレッドID> --body-file <本文> --attach <ファイル>` で下書きを作る。送るときは `--send <下書きID>` を使う。

**Why:** 2026-11-19 の TangoMuto 見積送付で、次の 3 つに引っかかった。
- 2.7MB の PNG を添付すると、gmail-draft の下書き作成が「処理に失敗しました」の一般エラーだけで止まった。PDF（410KB）だけなら通ったので、gws 中継を通せる大きさに上限がある。
- Gmail コネクタの create_draft に replyToMessageId を付けると、過去のやり取りが下書きに自動で引用される。引用の中に、11/16 に自社が送ったメールの秘書アプリの空き日程 URL が入っていた。そのため送信前のゲートが止めた。
- gmail-draft --send の整合チェックが、正式見積で初めて出す金額と、kim が指示した仕様（3面開放など）を「スレッドに根拠がない」として block にした。

**How to apply:**
- 画像は、PowerShell の System.Drawing で画質 88 の JPEG にする。1536×864 で約 300KB になる。変換後は目で確認する。
- 返信は gmail-draft の --thread-id で作る。こうすると In-Reply-To が付き、引用は付かない。
- 送る前に send-context-check.mjs を実行する。block の指摘が本文の誤りでないなら、--ack-consistency に理由を書いて送り、その理由を完了報告に書く。
- 送ったあとは、messages/<id>?format=full を読み戻し、添付と SENT ラベルが付いていることを確かめる。
- 関連: [[gmail-send-from-014-blockers]]
