---
count: 2
name: feedback-director-line-group-invite-bot
description: 業務委託ディレクターとの LINE グループには作成時に送信用「オージャスト連携bot」@154sqrqs を招待しておく。入っていないと精算・連絡文を Claude が送れず 管理者 の貼り付けになる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7f39e615-2db9-4035-b21f-2df2de19298a
  modified: 2026-10-28T01:15:54.998Z
---

2026-10-28 吉村日和さんの精算連絡で、LINE「ディレクター吉村日和(3)」に連携bot が入っておらず、aujust の push も `.env.local` 読み取りが deny で使えず、管理者 が貼り付けて送ることになった。

**Why:** ディレクターとのやり取り（精算・依頼・日程）は毎案件 LINE グループで発生し、bot 不在だと毎回 管理者 の手作業になる。
**How to apply:** ディレクターを新しくアサインして LINE グループを作る段取り・案内文には「@154sqrqs（オージャスト連携bot）をグループに招待」を必ず入れる。精算は skill director-settlement の手順で、送信前に bot の参加を確認し、参加していれば Claude が push する。[[project-director-settlement-yoshimura-2601007med]]

## 索引の要約
- 未参加だと Claude が送れず 管理者 貼り付け
