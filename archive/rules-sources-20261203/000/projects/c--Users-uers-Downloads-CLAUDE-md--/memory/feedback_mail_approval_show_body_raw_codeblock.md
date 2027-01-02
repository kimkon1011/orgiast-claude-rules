---
name: feedback-mail-approval-show-body-raw-codeblock
description: 送信承認を取るメール本文は「> 」引用ではなくコードブロックでそのまま表示する。mail-send-approval-gate は下書き本文の完全一致を探すため、引用記号があると kim が「送って」と言っても送れない
metadata:
  node_type: memory
  type: feedback
  originSessionId: f04d6d57-dd0a-4113-8e47-870ec5381a95
  modified: 2026-11-06T00:20:33.889Z
---

kim に送信承認を求めるメール本文は、下書きと一字一句同じ生テキストをコードブロック（```）に入れて表示する。行頭に「> 」を付けた引用形式にしない。承認語は漢字の「送って」「送信して」か「OK」「はい」だけが通る。ひらがなの「おくって」や、末尾が「？」の文は承認として扱われない。

**Why:** 2026-11-06、V220d 車検のガレージギルド宛メールで、本文を「> 」付きで表示した。そのため kim が「おくって」「送ってといったのに、送られない理由はなに？」と2回返しても送れず、kim の往復が2回増えた。`tools/mail-send-approval-gate.mjs` は、直前の kim 発言より前にある Claude の発言に、Gmail 下書きの本文が normalize（CRLF→LF・前後の trim）だけで丸ごと含まれているかを見る（`lib/approval-evidence.mjs` の approvedAfter）。「> 」が付くと一致しない。

**How to apply:** 承認待ちのメールでは、【kim 確認用の全文】の中で本文をコードブロックに入れる。gate 側の改善（引用記号を外してから照合する・ひらがなの承認語を認める）は別セッションで提案する。関連: [[feedback-ack-reason-no-completion-words]]
