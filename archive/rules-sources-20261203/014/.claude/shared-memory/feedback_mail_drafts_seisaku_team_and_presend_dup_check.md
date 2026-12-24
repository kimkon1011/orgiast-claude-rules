---
name: feedback-mail-drafts-seisaku-team-and-predraft-dup-check
description: メール下書きは全て seisaku-team@ に tools/gmail-draft.mjs で作る（MCP の kim@ 下書き禁止）。下書きを作る前に seisaku-team@ の送信済みを宛先で照会する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7fa342bc-6e49-4d57-b730-bd360dc7569b
  modified: 2026-10-25T04:31:53.133Z
---

メールの下書きは、全アカウント・全PCで **seisaku-team@orgiast.jp** に作る（kim 2026-10-25 指示）。手段は `node tools/gmail-draft.mjs --to … --subject … --body-file … --json`。Gmail MCP（create_draft 等）は認証アカウント kim@ の名義になるので使わない。送信は「送って」が出てから `gmail-draft.mjs --send <draftId>`（2026-10-25 に追加を実装中。ゲートは mail-draft-account-gate）。

**下書きを作る前に**、`node tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "<宛先アドレス> -in:drafts" --json` で送信済みを照会する。kim@ だけ見て「履歴なし」と判断しない。

**Why:** 2026-10-25、鹿沼案件で早川友希さんへの打診メールを kim@ に下書きし、kim@ の検索だけで「やり取りなし」と報告した。seisaku-team@ を見ると、10/22 に同じ 12/19・20 のディレクター打診がもう送られていた。照会は送信直前にだけ行う決まりだったので、二重の下書きを作るところまで進んでしまった。

**How to apply:** 外部の人へのメールを頼まれたら、①seisaku-team@ の送信済み・受信を宛先で検索 ②既送なら新規の下書きを作らず、「送信済み・返信待ち〇日」と報告し、必要なら催促の下書きを提案する ③未送なら seisaku-team@ に下書きを作る。関連 [[reference-seisaku-team-gmail-draft-route]]
