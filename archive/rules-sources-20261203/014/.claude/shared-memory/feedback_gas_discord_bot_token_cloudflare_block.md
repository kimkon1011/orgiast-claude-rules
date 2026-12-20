---
name: feedback-gas-discord-bot-token-cloudflare-block
description: "GASのUrlFetchAppでDiscord BotトークンAPI(/channels/{id}/messages等)を叩くと403 code:40333で弾かれることがある。原因はUrlFetchAppの固定User-AgentがCloudflareのボット検知に引っかかるため。Webhook方式に切り替えると回避できる"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eb02e7a8-f269-452d-9f55-0078dc292bf8
  modified: 2026-09-25T21:42:42.436Z
---

# GAS → Discord Bot トークンAPIが `403 {"code":40333}` で失敗する（権限問題に見えて実は違う）

2026-09-09 ブース制作アプリで実測。Discordチャンネルの権限（Botロールへの View Channel + Send Messages）
を正しく設定した**後**でも、GASの `UrlFetchApp` から Bot トークンで `POST /channels/{id}/messages` を
叩くと `403 {"message":"internal network error","code":40333}` で失敗し続けた。
`GET /users/@me`（トークン検証）は 200 で通るのに、`/channels/{id}` 系だけ 403 になるのが特徴。

**Why**: `code:40333` は Discord が **Cloudflare にブロックされたリクエスト**を返す時の専用エラーコード
（Discordが「Missing Access」等の通常エラーと違う形式で返す。日本語Discordコミュニティでは知られていないが
google-apps-script-community フォーラムに同一事象の報告あり）。GAS の `UrlFetchApp` は User-Agent を
カスタマイズできない仕様上の制約があり（Google公式Issue Trackerでも長年クローズされない要望）、
固定の `Mozilla/5.0 (compatible; Google-Apps-Script; ...)` がDiscordのCloudflare層のボット検知に
引っかかっていると見られる。ゲートウェイ接続を持たない「REST-onlyクライアント」全般が対象になりやすい。

**How to apply**:
- **これを見て「チャンネル権限が足りない」と早合点しない。** `GET /channels/{id}` 自体も403になるため
  権限エラーに見えるが、権限を正しく設定しても直らない場合はこの Cloudflare ブロックを疑う。
- **【2026-09-26 訂正・恒久対策】Discord Webhookの手動発行をuserに頼むのは誤り（過去に実際に頼んでしまい、
  後で自分でも解決できる経路が見つかった＝手渡し後悔の実例）。正しい恒久対策は、
  既にVercelにデプロイ済みの中継サーバー `discord-mcp-connector`
  (`c:\Users\uers\Downloads\CLAUDE.md配布\discord-mcp-connector`) を経由させること。**
  このサーバーは同じDiscord Bot tokenを使いながらVercelのサーバーレス環境から呼んでおり、
  同じCloudflareブロックを受けない（`app/api/feedback-intake/route.ts` が本番で実証済み）。
  GAS側は `discord.com` を直接叩かず、`https://discord-mcp-connector.vercel.app/api/<関連ルート>`
  を `FEEDBACK_RELAY_SECRET` のBearer認証で叩く形に変更する。**このパターンに気づかず
  「Webhookを発行してユーザーに手渡す」を先に選んでしまったことがある——次に同じ403に当たったら、
  まずこのメモと `project_discord_mcp_connector` を見て、中継への新エンドポイント追加を最初の選択肢にする。**
- 旧案（参考・非推奨）: Discord Webhook方式（`POST /api/webhooks/{id}/{token}`）も技術的には回避策になるが、
  ①発行にuserのブラウザ操作が要る ②`message_reference`（スレッド返信）に非対応、という欠点があり、
  中継サーバー経由の方が優れる（中継はBotトークンで動くのでスレッド返信も可能）。
- 診断のコツ: `UrlFetchApp.fetch('https://discord.com/api/v10/users/@me', {headers:{Authorization:'Bot '+token}})`
  が200なのに `/channels/{id}` 系だけ403になるという**非対称性**が、権限問題ではなくCloudflare問題である
  ことの決め手。両方403ならトークン自体が無効、`/users/@me`だけ通るなら本メモの事象を疑う。

関連: [[project_booth_production_app]]（緊急持ち出し依頼のDiscord通知で実際に踏んだ）、
[[project_discord_mcp_connector]]（恒久対策の中継サーバー本体）、
[[project_feedback_intake_relay_loop]]（同じ中継パターンが既に本番稼働している実例）
