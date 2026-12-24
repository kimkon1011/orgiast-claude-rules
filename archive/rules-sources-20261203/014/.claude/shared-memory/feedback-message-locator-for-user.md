---
count: 2
name: feedback-message-locator-for-user
description: メッセージ・通知を user に案内するときは、アプリと開くアカウント・送信者・場所・日時（時:分）・先頭行か件名の原文＋直接リンクを必ず書く（管理者 2026-10-26・全社ゲート message-locator-gate）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3052aef2-f3b8-4527-aceb-de745c0a9538
  modified: 2026-10-26T08:35:52.915Z
---

「Discord に送りました」「メールが届いています」「DM を開いて」のように、メッセージ・通知を user に案内するときは、次の5つを必ず書く。
1. アプリと開くアカウント（例: Discord の cr@ ログイン、Gmail の seisaku-team@）
2. 送信者（Bot 名・人の名前・メールアドレス）
3. 場所（DM の相手名・チャンネル名・ラベル）
4. 日時（日付と時:分）
5. 先頭行か件名を原文のまま＋そのメッセージへの直接リンク（Discord は https://discord.com/channels/<guild|@me>/<channel>/<message>）

できれば中身の要点も本文に書き、user が開かなくても判断できるようにする。

**Why:** 2026-10-26、「Discord の DM で今日19時ごろの通知を開き、届いているかと読みやすさを確認する」と書いたところ、管理者 に「どのアカウントからどんなメッセージが来ているかわからないので見つけられない。毎日1000件以上のメッセージを受け取っている」と指摘された。全プロジェクト・全PC・全アカウントへの適用を指示された。
**How to apply:** Discord・LINE・Gmail・Slack の通知を案内する文を書く前に、送信記録（message id・channel id・送信時刻・Bot 名）を実際に照会して埋める。全社ゲートは orgiast-claude-rules PR #1142（tools/message-locator-gate.mjs・MSG-LOCATOR）で、auto-merge を設定済み。営業返信の見張り（[[project-sales-reply-watch]]）の通知本文にも、Bot 名・日付・直接リンクを載せる改修が残っている。

## 索引の要約
- アカウント・送信者・場所・日時・先頭行＋直リンク・全社ゲート PR #1142（管理者 10/26）
