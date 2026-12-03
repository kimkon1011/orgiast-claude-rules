---
status: PROMOTE
count: 13
name: feedback-approval-as-gmail-draft
description: 社外/店舗宛メールの承認は「チャットでOK返信」ではなく、共有→gmail-draft.mjs で下書きまで作り 管理者 の操作を送信1回にする
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7596ca88-eb54-4f3f-8256-886c0e47372d
  modified: 2026-10-29T14:43:25.879Z
---

社外・店舗宛メールで 管理者 承認が要る時は、チャットで全文を見せて「OKと返信して」と頼まない。先に Claude が (1) 本文中の Drive/Sheet を `tools/drive-share.mjs --id <id> --to <宛先> --role writer|commenter` で共有し、(2) `tools/gmail-draft.mjs --to ... --subject ... --body-file ...`（seisaku-team@）で下書きを作り、(3) `tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "in:drafts to:<宛先>"` で読み戻す。管理者 にはチャットで「送ってよいか」の判断だけを聞き、OK が来たら Claude が `tools/gmail-draft.mjs --send <draftId>` で送信し、in:sent を読み戻して報告する（送信ボタンを 管理者 に押させるのも handoff-audit rule 2 違反と 2026-10-29 に差し戻された）。

**Why:** 2026-10-29 ラハイナ河本さん宛依頼で「OK返信→Claudeが送る」形にしてゲート差し戻しを10回以上繰り返した。下書き作成は Claude 側で完結できた。gmail-draft は本文に Sheet URL があると drive-share 未実行で止まる。Gmail MCP コネクタ（search_threads）は seisaku-team の下書きを返さなかった＝読み戻しは DWD の gmail-search.mjs を使う。

**How to apply:** 管理者 方針「外部送信は全部承認制」([[feedback-confirm-before-external-send]]) の下でも、承認の形は「下書きの送信ボタン」にする。関連: [[lahaina-autopilot]]
