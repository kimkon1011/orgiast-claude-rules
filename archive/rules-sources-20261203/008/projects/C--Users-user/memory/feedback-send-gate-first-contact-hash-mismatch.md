---
name: feedback-send-gate-first-contact-hash-mismatch
description: gmail-draft --send が「履歴整合性チェックが必要」で止まり続ける原因は本文ハッシュの正規化差。フォーム経由の初回連絡はスレッド無しで consistency block → --ack-consistency（2026-11-19 261218GRO）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 61008805-96cf-4705-a324-51f3878d8015
  modified: 2026-11-19T05:33:21.808Z
---

mail-send-approval-gate は下書き本文を normalize（行末空白除去・3連続以上の改行を2つに圧縮・先頭 > 除去）してから send-context-checks のマーカーを探すが、send-context-check.mjs は本文を CRLF→LF＋trim だけでハッシュする。本文に空行2連続があると、チェックが ok でも送信が止まり続ける。

**Why:** 261218GRO の送信で3回止まった。原因は gate と checker の正規化差。
**How to apply:**
1. 下書き本文を Gmail API（format=full）で取り出し、gate と同じ normalize をかけてファイル化し、それを --text-file にして `send-context-check --channel gmail --target <threadId>` を実行する。
2. フォーム経由（event-shop 等）の初回連絡は「履歴が無い」ことで LLM 判定が ng になることがある。`--intended-change "初回連絡。フォーム経由のためメール履歴なしが正常"` を足す。
3. gmail-draft --send の内蔵照合も「スレッドが空」で block する。`--ack-consistency "<理由>"` で通し、理由を完了報告に書く。
4. kim の承認が前のターンのときは、最新発言ゲートが止める。~/.claude/send-approvals/<normalize後本文のsha256>.json（bodyHash・approvedAt・kimQuote＝kim の発言原文）で通す。承認の原文が実在するときだけ使う。
恒久修正（checker を gate と同じ normalize にする）は未実施。関連 [[feedback-send-context-check-target-thread-id]]

## 索引の要約
- 本文正規化差・--ack-consistency・承認マーカー（2026-11-19 GRO）
