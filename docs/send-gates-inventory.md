# 送信前の検査一覧

生成コマンドは `node tools/send-gates-inventory.mjs --write` です。
静的に抽出した候補です。停止は設定や例外により警告になる場合があります。環境変数は同じファイル内の候補、入口は相対 import で到達できるものです。動的な符号や実行時の分岐は網羅しません。

| 符号 | 定義 | 判定 | 環境変数候補 | 案内 | 入口 |
|---|---|---|---|---|---|
| APPROVAL_LEDGER_FAILED | tools/beeper-gateway.mjs:337 | 未確認 | HUMAN_ASK_GATE | — | beeper-gateway |
| APPROVAL_LEDGER_FAILED | tools/beeper-gateway.mjs:339 | 未確認 | HUMAN_ASK_GATE | — | beeper-gateway |
| RATE_LIMIT_CHAT | tools/beeper-send.mjs:72 | 未確認 | — | — | beeper-send |
| RATE_LIMIT_TOTAL | tools/beeper-send.mjs:82 | 未確認 | — | — | beeper-send |
| INTERNAL_OPT_IN_NOT_INTERNAL | tools/beeper-send.mjs:419 | 未確認 | — | — | beeper-send |
| RECIPIENT_UNRESOLVED | tools/discord-dm.mjs:48 | 未確認 | — | — | discord-dm |
| DISCORD_TOKEN_MISSING | tools/discord-dm.mjs:79 | 未確認 | — | — | discord-dm |
| [EXTERNAL-CHANNEL-UNMONITORED] | tools/external-channel-unmonitored-gate.mjs:37 | 未確認 | — | tools/gate-remedies.md | 未確認 |
| HANDBACK_TAG_UNSTRIPPED | tools/gmail-draft.mjs:67 | 停止 | — | — | beeper-send, gmail-draft |
| TEMA_TAG_UNSTRIPPED | tools/gmail-draft.mjs:69 | 停止 | — | — | beeper-send, gmail-draft |
| [SHARE-BEFORE-SEND] | tools/gmail-draft.mjs:351 | 停止 | — | — | beeper-send, gmail-draft |
| internal-recipient-gmail-guard | tools/internal-recipient-gmail-guard.mjs:2 | 停止 | — | tools/gate-remedies.md | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| DUP_CHAT_SEND | tools/lib/chat-send-guard.mjs:9 | 未確認 | — | — | beeper-send, line-group-send |
| EMPTY_ACK_REPLY | tools/lib/first-sentence-answer.mjs:72 | 未確認 | — | 定義行を参照 | beeper-send, discord-dm, gmail-draft, line-group-send |
| INTERIM_NO_PROMISE | tools/lib/first-sentence-answer.mjs:75 | 未確認 | — | 調べ中と伝えるときは「わかったらこちらから連絡します」まで書き、相手が送り直さなくてよいようにする。 | beeper-send, discord-dm, gmail-draft, line-group-send |
| TEMA_BLOCKED | tools/lib/handback-guard.mjs:33 | 停止 | ORGIAST_HANDBACK_GUARD | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| HANDBACK_BLOCKED | tools/lib/handback-guard.mjs:47 | 未確認 | ORGIAST_HANDBACK_GUARD | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| TICKET_NOT_FOUND | tools/lib/human-ask.mjs:70 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| EMPTY_PROMISE | tools/lib/human-ask.mjs:137 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| UNBACKED_CLAIM | tools/lib/human-ask.mjs:143 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 進行形・完了形の作業には [証跡: order-&lt;PC>#&lt;指示ID>] または [証跡: beeper#&lt;id>] を付ける。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| NO_TICKET | tools/lib/human-ask.mjs:168 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 人に頼む前に経路の棚卸しチケットを作る：node tools/human-ask-ticket.mjs ticket new … | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| TICKET_MISMATCH | tools/lib/human-ask.mjs:178 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 宛先・依頼原文・作成時刻が一致する24時間以内のチケットを作り直す。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| BUNDLED | tools/lib/human-ask.mjs:184 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 依頼を1件ずつ分け、1依頼1チケットで作り直す。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| TICKET_MISMATCH | tools/lib/human-ask.mjs:187 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 宛先・依頼原文・作成時刻が一致する24時間以内のチケットを作り直す。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| TICKET_MISMATCH | tools/lib/human-ask.mjs:190 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 依頼種類が本文と一致するチケットを作り直す。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SELF_EXECUTABLE | tools/lib/human-ask.mjs:197 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| ROUTES_MISSING | tools/lib/human-ask.mjs:200 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 定義行を参照 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| ROUTE_NO_EVIDENCE | tools/lib/human-ask.mjs:207 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 定義行を参照 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| FOUND_BUT_ASKED | tools/lib/human-ask.mjs:209 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 既に見つかった物を人に頼まず、その資料を使って進める。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| CAN_PROCEED | tools/lib/human-ask.mjs:210 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 無くても実行できるなら人に頼まず、そのまま実行する。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SELF_PRECONDITION | tools/lib/human-ask.mjs:211 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 定義行を参照 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| NO_DECISION_SOURCE | tools/lib/human-ask.mjs:212 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 決定の出典と原文をチケットに記録する。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| STALE_ITEM | tools/lib/human-ask.mjs:218 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 古い件は、まだ要るか・自分で進められないかを確かめ直してから依頼する。 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| NO_KIM_APPROVAL | tools/lib/human-ask.mjs:224 | 停止 | HUMAN_ASK_GATE, UNBACKED_CLAIM_GATE, EMPTY_PROMISE_GATE | 定義行を参照 | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_FAIL_COST | tools/lib/order-spec-check.mjs:183 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_TABLE_MISSING | tools/lib/order-spec-check.mjs:198 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_ORIGINAL_MISSING | tools/lib/order-spec-check.mjs:199 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_TABLE_MISSING | tools/lib/order-spec-check.mjs:202 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_PENDING | tools/lib/order-spec-check.mjs:206 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_ORIGIN_INVALID | tools/lib/order-spec-check.mjs:207 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_ORIGIN_MISMATCH | tools/lib/order-spec-check.mjs:208 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_SUBSTITUTE_NO_CONSTRAINT | tools/lib/order-spec-check.mjs:211 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_STALE_SUBSTITUTE | tools/lib/order-spec-check.mjs:212 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_DIFF_UNDECLARED | tools/lib/order-spec-check.mjs:214 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_ROUTE_CHANGED | tools/lib/order-spec-check.mjs:217 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_ROUTE_CHANGED | tools/lib/order-spec-check.mjs:220 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| SPEC_PENDING | tools/lib/order-spec-check.mjs:222 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PRE_SEND_REQUIRED | tools/lib/pre-send-marker.mjs:25 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| UNREAD_IMAGE | tools/lib/pre-send-reply-check.mjs:183 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DONE_REINSTRUCTED | tools/lib/pre-send-reply-check.mjs:188 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| METHOD_CHANGE_AFTER_COMMIT | tools/lib/pre-send-reply-check.mjs:190 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| PLACEMENT_CONFLICT | tools/lib/pre-send-reply-check.mjs:193 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DATETIME_CONFLICT | tools/lib/pre-send-reply-check.mjs:197 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| QUANTITY_CONFLICT | tools/lib/pre-send-reply-check.mjs:199 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| ADDRESS_CONFLICT | tools/lib/pre-send-reply-check.mjs:202 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| PRE_SEND_REPLY_BLOCKED | tools/lib/pre-send-reply-check.mjs:332 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| PRE_SEND_REPLY_BLOCKED | tools/lib/pre-send-reply-check.mjs:340 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_REF_OUTLIER | tools/lib/purchase-compare-check.mjs:120 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_EXEMPT_INVALID | tools/lib/purchase-compare-check.mjs:196 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_NO_CONDITION | tools/lib/purchase-compare-check.mjs:211 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_TOO_FEW | tools/lib/purchase-compare-check.mjs:212 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_ROW_INCOMPLETE | tools/lib/purchase-compare-check.mjs:214 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_ROW_INCOMPLETE | tools/lib/purchase-compare-check.mjs:216 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_NO_SELECTION | tools/lib/purchase-compare-check.mjs:217 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_NOT_CHEAPEST | tools/lib/purchase-compare-check.mjs:223 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| PC_OUTLIER | tools/lib/purchase-compare-check.mjs:229 | 未確認 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| STALE_LOCK_TAKEN | tools/lib/send-approval-gate.mjs:64 | 未確認 | SEND_APPROVAL_GATE | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| STANDING_PERMISSION_MISMATCH | tools/lib/send-approval-gate.mjs:100 | 停止 | SEND_APPROVAL_GATE | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| APPROVAL_LEDGER_FAILED | tools/lib/send-approval-gate.mjs:104 | 停止 | SEND_APPROVAL_GATE | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| APPROVAL_READ_FAILED | tools/lib/send-approval-gate.mjs:112 | 停止 | SEND_APPROVAL_GATE | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| NO_SHOWN_BODY | tools/lib/send-approval.mjs:89 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| NOT_APPROVED | tools/lib/send-approval.mjs:96 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| CHANNEL_MISMATCH | tools/lib/send-approval.mjs:110 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| REJECTED | tools/lib/send-approval.mjs:112 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| EDIT_REQUESTED | tools/lib/send-approval.mjs:113 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| BODY_MISMATCH | tools/lib/send-approval.mjs:119 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| ALREADY_CONSUMED | tools/lib/send-approval.mjs:122 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| EXPIRED | tools/lib/send-approval.mjs:123 | 停止 | — | — | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| UNVERIFIED_${field} | tools/lib/send-consistency.mjs:98 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DEGRADED_${field} | tools/lib/send-consistency.mjs:100 | 警告 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| UNAVAILABLE_${field} | tools/lib/send-consistency.mjs:103 | 警告 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| UNSUPPORTED_scheduledSends | tools/lib/send-consistency.mjs:108 | 警告 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DUP_SENT_BY_USER | tools/lib/send-consistency.mjs:135 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DUP_ALREADY_SENT | tools/lib/send-consistency.mjs:143 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DUP_SCHEDULED | tools/lib/send-consistency.mjs:145 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DUP_OTHER_DRAFT | tools/lib/send-consistency.mjs:146 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DATE_WEEKDAY_MISMATCH | tools/lib/send-consistency.mjs:148 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DATE_PAST | tools/lib/send-consistency.mjs:157 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| NAME_MISMATCH | tools/lib/send-consistency.mjs:173 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| CC_MISSING | tools/lib/send-consistency.mjs:174 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| CAL_MISMATCH | tools/lib/send-consistency.mjs:178 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| CONTRADICTS_PAST | tools/lib/send-consistency.mjs:184 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| INBOUND_NEWER | tools/lib/send-consistency.mjs:186 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| INBOUND_CONFLICT | tools/lib/send-consistency.mjs:187 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| DIRECTIVE_NOT_APPLIED | tools/lib/send-consistency.mjs:191 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| UNVERIFIED_directives | tools/lib/send-consistency.mjs:192 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| SEND_CONTEXT_REQUIRED | tools/lib/send-context.mjs:29 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| GATE_BLOCKED | tools/lib/send-ledger-adapters.mjs:174 | 停止 | — | — | 未確認 |
| NO_SENT_COUNT | tools/lib/send-unblock.mjs:107 | 停止 | — | — | 未確認 |
| ALREADY_SENT | tools/lib/send-unblock.mjs:110 | 停止 | — | — | 未確認 |
| NOT_APPROVED | tools/lib/send-unblock.mjs:113 | 停止 | — | — | 未確認 |
| ALREADY_RECORDED | tools/lib/send-unblock.mjs:117 | 停止 | — | — | 未確認 |
| CLAIM_ACTIVE | tools/lib/send-unblock.mjs:123 | 停止 | — | — | 未確認 |
| DUPLICATE | tools/lib/send-unblock.mjs:130 | 停止 | — | — | 未確認 |
| NG_NO_EVIDENCE | tools/lib/send-unblock.mjs:212 | 停止 | — | — | 未確認 |
| TEMA_NO_RECORD | tools/lib/unattended-tema.mjs:21 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| HUMAN_ASK_BLOCKED | tools/line-group-send.mjs:144 | 停止 | — | — | line-group-send |
| HUMAN_ASK_BLOCKED | tools/line-group-send.mjs:146 | 停止 | — | — | line-group-send |
| PREMISE_BLOCKED | tools/line-group-send.mjs:195 | 停止 | — | — | line-group-send |
| mail-consistency-gate | tools/mail-consistency-gate.mjs:2 | 停止 | — | tools/gate-remedies.md | 未確認 |
| [MAIL-CONSISTENCY] | tools/mail-consistency-gate.mjs:44 | 未確認 | — | tools/gate-remedies.md | 未確認 |
| mail-draft-account-gate | tools/mail-draft-account-gate.mjs:2 | 未確認 | ORGIAST_MAIL_ACCOUNT_GATE | tools/gate-remedies.md | 未確認 |
| mail-send-approval-gate | tools/mail-send-approval-gate.mjs:2 | 停止 | — | tools/gate-remedies.md | 未確認 |
| oneoff-send-gate | tools/oneoff-send-gate.mjs:2 | 停止 | — | — | 未確認 |
| UNVERIFIED_CLAIM | tools/pre-send-reply-check.mjs:12 | 未確認 | — | — | 未確認 |
| NO_RECORD | tools/send-claim-check.mjs:56 | 未確認 | — | — | 未確認 |
| GENERALIZED | tools/send-claim-check.mjs:63 | 未確認 | — | — | 未確認 |
| NO_RECORD | tools/send-claim-check.mjs:69 | 未確認 | — | — | 未確認 |
| AMBIGUOUS_MULTI_RECORD | tools/send-claim-check.mjs:70 | 未確認 | — | — | 未確認 |
| CLAIM_MISMATCH | tools/send-claim-check.mjs:72 | 未確認 | — | — | 未確認 |
| SEND_CONSISTENCY_BLOCKED | tools/send-consistency-check.mjs:356 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| SECRET_DETECTED | tools/send-consistency-check.mjs:356 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| SEND_CONSISTENCY_BLOCKED | tools/send-consistency-check.mjs:394 | 停止 | — | — | beeper-send, discord-dm, gmail-draft, line-group-send |
| send-ledger | tools/send-ledger.mjs:2 | 停止 | — | tools/gate-remedies.md | 未確認 |
| send-unblock | tools/send-unblock.mjs:2 | 停止 | — | tools/gate-remedies.md | 未確認 |
| share-before-send-gate | tools/share-before-send-gate.mjs:2 | 停止 | — | tools/drive-share.mjs | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
| [SHARE-BEFORE-SEND] | tools/share-before-send-gate.mjs:183 | 停止 | — | tools/drive-share.mjs | beeper-gateway, beeper-send, discord-dm, gmail-draft, line-group-send |
