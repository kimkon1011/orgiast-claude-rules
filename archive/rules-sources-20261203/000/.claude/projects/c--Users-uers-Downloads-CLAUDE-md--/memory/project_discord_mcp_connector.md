---
name: project-discord-mcp-connector
description: Discord を Claude.ai のカスタムコネクタとして使うための MCP (Streamable HTTP + OAuth 2.1 DCR) サーバ。本番稼働中
metadata: 
  node_type: memory
  type: project
  originSessionId: f067d7fe-76cf-41f7-b695-dfa22d267588
  modified: 2026-10-17T00:26:34.706Z
---

# discord-mcp-connector

Claude.ai の「Connect tools」用 Discord MCP コネクタ。`mcp-handler` + Next.js 15 App Router 実装、Vercel デプロイ。**2026-06-03 接続完了、本番稼働中**。

## 場所と URL

- **ローカル**: `c:\Users\uers\Downloads\CLAUDE.md配布\discord-mcp-connector\`
- **Vercel project**: `kimkon-s-projects/discord-mcp-connector`
- **Production endpoint (canonical)**: `https://discord-mcp-connector.vercel.app/api/mcp`
- **Alias endpoint (Claude.ai project setup 用、URL 重複回避)**: `https://discord-mcp-connector.vercel.app/api/mcp-orgiast` ← Next.js rewrite で同じハンドラに着く。Claude.ai は account 内 URL 完全一致で「A server with this URL already exists」を出すため、personal connector と project setup connector を両方使う場合はこちらを使う
- **OAuth 承認 password** (= `MCP_BEARER_TOKEN`): `797099a090a6b88bc69cfe8bfdabd87347f4c52668486685bdc6c2cebe858c9d`
- **Discord Application**: `clawd-connector` (client_id `1511684767546871818`)
- **Discord Guild**: orgiast (id `715211007307284530`)
- **Bot 権限**: **Administrator** (2026-06-05 から)。理由: orgiast 300+ channel の多くが private で個別 permission 付与が運用負担過大なため。**前提**: MCP server には destructive tool (kick/ban/delete_channel/delete_message/server settings 変更系) を **絶対に追加しない**。Bot Token が漏れた場合は Reset Token + Vercel env 更新で 2 ステップ復旧

## 提供 Tools (16)

`send_message` / `reply_message` / `send_dm` / `list_messages` / `search_messages` / `list_guilds` / `list_channels` / `get_channel` / `list_members` / `search_members` / `get_member` / `add_reaction` / `remove_reaction` / `upload_attachment` / `list_dms` (User only) / `read_dm` (User only)

各 tool に `user_mode: boolean` argument あり。`true` で `DISCORD_USER_TOKEN`、`false` (default) で `DISCORD_BOT_TOKEN`。User Token は未設定なので DM 系 tool を user_mode で呼ぶとエラー (ToS リスクあり、入れるか要判断)。

## 認証フロー (重要)

Claude.ai のカスタムコネクタは **OAuth 2.1 + Dynamic Client Registration を要求**。Bearer Token 単発は受け付けない。必要なエンドポイント:

- `GET /.well-known/oauth-protected-resource` (RFC 9728)
- `GET /.well-known/oauth-authorization-server` (RFC 8414)
- `POST /oauth/register` (RFC 7591 DCR)
- `GET /oauth/authorize` (consent page、kim が `MCP_BEARER_TOKEN` を貼る)
- `POST /oauth/token` (code → access_token、PKCE S256 検証)

実装は **HMAC-SHA256 self-contained token 方式** (stateless)。Vercel serverless でも storage 不要。署名鍵は `MCP_BEARER_TOKEN` を再利用。

## Vercel 環境変数

| Name | 用途 |
|---|---|
| `DISCORD_BOT_TOKEN` | Bot 認証 (orgiast Bot `clawd-connector`) |
| `DISCORD_DEFAULT_GUILD_ID` | `715211007307284530` (orgiast) |
| `MCP_BEARER_TOKEN` | OAuth 承認 password + HMAC 署名鍵 |
| `DISCORD_USER_TOKEN` | 未設定 (DM 全件取得を有効化する場合のみ追加) |

## Claude.ai 登録手順 (再登録するとき)

1. https://claude.ai/customize/connectors
2. Add custom connector → URL `https://discord-mcp-connector.vercel.app/api/mcp` のみ
3. Claude.ai が OAuth metadata 自動 discovery → DCR → 承認ページへ redirect
4. 承認ページで `MCP_BEARER_TOKEN` を貼って Approve
5. 接続完了。ツール権限は default「承認が必要」(per-call confirm)

## 重要な罠 (実装時に踏んだ)

1. **mcp-handler は basePath 必須**: `/api/[transport]/route.ts` 配置時は `{ basePath: "/api" }` を渡す。default は `/mcp` 前提
2. **Claude.ai は OAuth 必須**: Bearer 単発を受け付けず「Couldn't register with sign-in service」エラー。最初から OAuth 実装が正解
3. **Discord Application 名**: "claude" / "discord" を含むと作成 reject (詳細は [[feedback-discord-app-name-restrictions]])
4. **Streamable HTTP は SSE 形式レスポンス**: `Accept: application/json, text/event-stream` 必須

## 由来

2026-06-03、kim から「Discord のカスタムコネクタを作りたい」依頼。「オージャストに質問」プロジェクトの Chat スロット用。同日 OAuth 含めて全自動デプロイ + 接続完了。

## 索引の要約
- destructive tool禁止

**【2026-10-17 実測】Administrator が外れている**: ロール 1511687036413677648 の権限が 274877975552（管理者なし）になり、10/15 11時頃から限定チャンネル（#claude-code 1508437329247862794・秘書 1427460546030207087 等）が MCP 2系統とも `403 50001`。10/15 01時台はまだ投稿できていた。外した主体・理由は transcript/memory/git に記録なし、監査ログは権限不足で読めない。Bot は自分の最上位ロールを編集できないので復旧はサーバー所有者（kim）の画面操作のみ。kim に「管理者 ON」を依頼中。**403 を見たら「送れなかった」で済ませず、まず別の限定チャンネルで比較して Bot 権限全体の問題か切り分ける**（このとき403を残TODOに回して放置し、kim に指摘された）。

**関連**: [[feedback_discord_mcp_no_destructive_tools]] — Bot が Administrator 権限を持つため destructive tool を足さない

**関連**: [[feedback_discord_members_without_intent]] — GUILD_MEMBERS intent 無しでもメンバー取得は実用十分
