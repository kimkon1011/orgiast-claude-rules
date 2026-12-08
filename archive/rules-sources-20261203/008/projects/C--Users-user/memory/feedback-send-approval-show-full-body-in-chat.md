---
name: feedback-send-approval-show-full-body-in-chat
description: 社外メールの承認依頼は本文全文をチャットに出す。Doc URL だけだと gmail-draft --send がフックで止まり、承認を取り直しになる（2026-11-16 TAO）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 63ea8a59-c7bf-4dee-bf73-397c91ac933c
  modified: 2026-11-17T02:48:25.696Z
---

社外メールの「送ってよい」を求めるときは、Doc の URL だけでなく、本文の全文を記号なし（コードブロック可）でチャットに出す。宛先・Cc・件名・添付・見積の発行日も一緒に書く。

**Why:** 2026-11-16 TAO（261209TAO）で、返信文を Google Doc の URL で示して「送ってよい」をもらった。ところが gmail-draft.mjs --send が PreToolUse フックで止まった。フックの理由は「下書き本文の全文が、承認より前の Claude の発言に見つからない」。そのため kim に承認をもう一度頼むことになった。

**How to apply:** 承認依頼を書く時点で本文の全文を【kim 確認用の全文】に入れる。同じ時点で見積 PDF の発行日も当日か確認する（[[feedback-quote-issue-date-check]]）。送信手順は send-context-check（--target にスレッドID）→ gmail-draft で下書きを作成 → --send <draftId>。送信フックが承認とみなすのは kim の最新の1通だけ。「送って良い／送った？」のように最後の行が質問だと止まるので、kim に「送って」とだけ返してもらう。送信前の確認（send-context-check）は添付を見られないため、「見積書を添付しました」と書いた本文を「未対応」と誤って判定することがある。そのときは --intended-change で添付の中身（No・発行日・金額）を書けば通る（2026-11-17 TAO）。関連: [[feedback-read-thread-before-send]] [[feedback-send-context-check-target-thread-id]]

## 索引の要約
- Doc URL だけだと --send がフックで止まり承認を取り直し（2026-11-16 TAO）
