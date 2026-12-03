---
name: feedback-payment-reminder-individual-dm
description: 入金催促は必ず個別メッセージ(1対1)で送る。グループに送らない。請求書を出したら入金確認まで Claude が追いかける（invoice-payment-chase skill）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7f4e6564-dcb3-41fe-be10-661adcf7410c
  modified: 2026-10-28T23:53:05.392Z
---

入金・支払いの催促は、請求をグループで案内した場合でも**必ず相手との個別メッセージ（1対1）で送る**。グループには送らない。冒頭で「キムコンに代わって Claude Code（AIアシスタント）が入金確認をしてご連絡しています」と名乗る。

さらに、請求書を発行・送付したら**入金確認まで Claude が追いかける**（台帳登録→freee 銀行明細で消し込み→未入金は個別催促→入金検知で kim に報告）。手順は `~/.claude/skills/invoice-payment-chase/SKILL.md`。

**Why:** 2026-10-29 EOマリオ懇親会の立替精算（6社×¥7,072）で未入金の米倉さんへの催促を「新マリオ」グループに @メンション付きで送ってしまい、kim から「グループじゃなくて個別メッセージで」と指摘。送信約3分後に全員に対して取り消し、個別で送り直した。未払いを他メンバーの前で晒すのは関係を損なう。

**How to apply:** 催促・督促・未入金連絡はすべて個別メッセージで送る。送信先を決める時点で「グループか個人か」を確認し、グループなら送らない。Messenger の個別送信は skill の `scripts/messenger-dm.mjs`（宛先ヘッダ検証つき）を使う。関連: [[feedback-show-sent-content-in-chat]]
