---
status: PROMOTE
count: 3
name: feedback-ack-reason-no-completion-words
description: gmail-draft --send の --ack-consistency 理由に「送信済み」等の完了語を書くと outbound-claim-evidence-gate が「下書きを読み戻せない」と誤ったメッセージで止める
metadata:
  node_type: memory
  type: feedback
  originSessionId: f04d6d57-dd0a-4113-8e47-870ec5381a95
  modified: 2026-11-04T02:17:48.492Z
---

`gmail-draft.mjs --send <id> --ack-consistency "<理由>"` の理由文に「送信済み」「完了」などの完了語を入れない。

**Why:** 2026-11-04 V220d 車検の追加情報メール（新栄自動車工業宛）で、理由に「同文面を他5社には送信済み」と書いたら3回ブロックされた。outbound-claim-evidence-gate はコマンド文字列そのものを社外送信本文として走査し、理由文の「送信済み」を証拠なしの完了主張と判定する。さらに実 transcript を読む途中で例外が出て catch 節に落ち、「送信予定の下書き本文を読み戻せない」という見当違いのメッセージを出す（下書きの読み戻し自体は HTTP 200 で成功していた。scratchpad で gate を直接 spawn して再現済み）。

**How to apply:** ack 理由は誤検知の根拠だけを書く（例: 「誤検知: 臨時運行許可は車検切れ車両の回送制度（国交省 rinjiunkou.html）」）。同じ「読み戻せない」で止まったら、まずコマンド文字列に完了語が無いかを見る。gate 側の修正（catch のメッセージを実際の例外にする・--ack-consistency の値を走査対象から外す）は未対応。関連: [[feedback-classifier-coexistence-bash-rules]]
