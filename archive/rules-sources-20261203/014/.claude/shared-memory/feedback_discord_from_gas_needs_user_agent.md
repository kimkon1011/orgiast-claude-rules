---
name: feedback-discord-from-gas-needs-user-agent
description: GASからDiscord webhookへPOSTするときUser-Agentを明示しないとCloudflareが429/error code 1015で弾く。送信結果は必ずレスポンスコードで検証する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 432772ec-abdb-4ef6-a07b-332117cd8971
  modified: 2026-08-19T09:46:40.327Z
---

**GAS (`UrlFetchApp`) から Discord webhook へ POST するときは `headers: { 'User-Agent': 'DiscordBot (<URL>, <version>) <app名>' }` を必ず付ける。** 付けないと Cloudflare が **HTTP 429 / `error code: 1015`** を返して1通も届かない。GAS 既定の User-Agent が Discord 側でブロックされるため。ローカル PC の Node/curl から同じ webhook を叩くと成功するので、「webhook は生きている＝実装も正しい」と誤診しやすい。

**Why:** 2026-08-19 ブース制作アプリの手配物 承認依頼通知で発生。webhook を read-only の GET で検証して有効だと確認し、Script Property にも正しく入っていたのに `discordSent:false`。レスポンスコードを返すよう仕込んで初めて `429 / 1015` と判明し、User-Agent を足したら即座に届いた。[[project_claude_watch_inbox]] で同じ罠を踏んでいたのに、別プラットフォーム(GAS)で再発した。

**How to apply:**
- 送信関数は **成功/失敗の真偽値だけを返さない**。`{ sent, code, reason(レスポンス本文の先頭) }` を返し、呼び出し元の戻り値に載せる。`catch { return false }` で潰すと原因に永久に辿り着けない。
- 429 のうち **`1015` は IP レベルのブロックなので即リトライしても無駄**。それ以外の 429 だけ数秒待って1度再送する。
- 「送った」と報告する前に **受信側を実際に見る**（Discord MCP `list_messages` で本文・表示名・文字化けを確認）。戻り値が true でも本文が壊れていることがある → [[feedback_delivery_verify_real_render]]
- webhook の宛先チャンネルは **`GET https://discord.com/api/webhooks/***REDACTED***`（読み取り専用・投稿しない）** で `channel_id` を取り、`get_channel` でチャンネル名まで確認してから使う。人に「webhook をください」と頼む前にこれで既存 webhook を同定できる。
- 表示名は webhook の登録名に引きずられるので、payload の `username` で上書きする。

関連: [[project_claude_watch_inbox]] [[feedback_delivery_verify_real_render]] [[feedback_execute_verify_before_done]] [[project_booth_procurement_request]]

## 索引の要約
- [[feedback_gas_funnel_bridge_to_local_app]]
