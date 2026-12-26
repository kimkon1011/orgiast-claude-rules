---
count: 2
name: feedback-discord-posts-require-here
description: 212coffee 向け Discord 投稿（アプリの Webhook・Claude からの連絡）は毎回 @here を付ける。付けないとメンバーが気づかない（nishi 2026-10-04 指示）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e7cb1819-5590-4cc6-be1f-6bf2d4e687e5
  modified: 2026-10-04T06:10:44.381Z
---

Discord の #212-coffee（サーバー 715211007307284530 / チャンネル 1384369556423704678、Webhook 名「212coffee 業務チェック」）へ流す投稿は、アプリの自動投稿も Claude からの連絡文も、**毎回 `@here` を本文先頭に入れる**。

**Why:** 2026-10-04、nishi が実画面を見て「@here を入れないと、入っている人が分からない」と指摘。埋め込み（embed）だけの投稿は通知が飛ばず、チェック完了も日報も見落とされる。

**How to apply:**
- カフェ業務チェックアプリは `lib/notify.js` の送信チョークポイントで `content: "@here"` と `allowed_mentions: { parse: ["everyone"] }` を全 payload に付与する（個々の payload builder に書かない。経路を増やしても漏れないように）。
- Claude が Discord へ文章を投稿するときも先頭に `@here`。ただし GitHub の @メンション deny ガード（[[project-internal-recipient-gmail-guard]]）とは別物で、あちらは `gh pr comment` の @user が対象。
- 社内ボット（orgiast-discord-bot-token）はこのサーバーに未参加で 403。チャンネル名の解決やボット投稿はできない。Webhook 経由だけが通る。
- 関連: [[project-cafe-checklist-app]]

## 索引の要約
- embed だけでは通知が飛ばない。アプリは lib/notify.js の送信点で一括付与。社内ボットはサーバー未参加で 403
