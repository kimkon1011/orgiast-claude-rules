---
name: reference-aujust-discord-bot-tanom-bridge
description: aujust-sales-automation の DISCORD_BOT_TOKEN は bot「tanom-bridge」(id 1519223622781112403)。orgiast guild には居るがチャンネル権限が無く督促投稿が 50001 で落ちる
metadata:
  type: reference
---

`aujust-sales-automation` 本番の `DISCORD_BOT_TOKEN` は **bot `tanom-bridge` / id `1519223622781112403`**（aujust チェックアウトの `.env.local` から実トークンを取り `GET /users/@me` で確定・2026-09-16）。orgiast guild `715211007307284530` には 2026-06-24 に join 済み、保持ロールは `1519223968500813927` のみ。

orgiast guild には他に3体の bot が居る。**混同しないこと**:

| bot | id | 備考 |
|---|---|---|
| tanom-bridge | 1519223622781112403 | aujust が使う。対象chの権限なし |
| clawd-connector | 1511684767546871818 | discord-mcp-connector。Administrator |
| ClaudeInboxBridge | 1508433902518141008 | `~/.claude/orgiast-discord-bot-token.txt` の bot。376ch中7chしか読めない |
| clawdbot | 1482281583204630649 | 2026-03-14 join |

**Why:** 督促 cron `/api/cron/dunning-push` が責任者グループ `1427460546030207087` と請求書発行（営業＋経理）`1382863987259080835` への投稿で `403 Missing Access (code 50001)` を返し続けていた。担当者DMは成功するので token は有効＝原因は guild/チャンネル権限側。真因は **両チャンネルの `permission_overwrites` に tanom-bridge 本人 id もそのロール id も無く、@everyone の deny を継承していた**こと。コード・env・トークン差し替えは不要で、必要なのは Discord 側の権限付与だけ。

**How to apply:** 50001(Missing Access) は「見えてすらいない」、50013(Missing Permissions) は「見えるが送れない」。この2つを区別すれば bot 特定と権限診断が一気に縮む。aujust の Discord 不調を見たら、まず `.env.local` → `GET /users/@me` で **どの bot か**を確定してから権限を疑う（社内に同名系 bot が4体あるため「Administrator を確認した」記憶は別 bot のものでありうる）。関連: [[feedback_discord_bot_rest_reads_7_of_376_channels]] [[project_discord_mcp_connector]] [[feedback_discord_mcp_no_destructive_tools]]

## 追記 2026-09-17: 403 は解消済み（権限は付与された）

実測（clawd-connector と tanom-bridge の両トークンで直照会）: 対象2チャンネルとも
`permission_overwrites` に **tanom-bridge 本人 id (type=1) が `allow=23552` / `deny=0`** で入っている
（23552 = VIEW_CHANNEL 1024 + SEND_MESSAGES 2048 + SEND_TTS 4096 + EMBED_LINKS 16384）。
tanom-bridge 自身のトークンで `GET /api/v10/channels/<id>` が **両方 200**（09-16 時点は 403）。
→ **このチャンネル権限の件はクローズ**。以後 aujust の督促が届かない時は権限を疑う前に
「本番にルートが在るか」（`/api/cron/dunning-push` が 404 か 401 か）を先に見ること。

## 追記 2026-09-25: 403 が再発。ただし原因は「チャンネル権限」ではない（ギルド全体の 403）

実測（読み取りのみ・権限変更なし）:

| bot | トークン入手元 | `GET /users/@me` | `GET /users/@me/guilds` | `GET /guilds/715211007307284530` | `GET /channels/1427460546030207087` |
|---|---|---|---|---|---|
| tanom-bridge (1519223622781112403) | aujust `.env.local` の `DISCORD_BOT_TOKEN` | OK | orgiast 1件 | **403** | **403** |
| clawd-connector (1511684767546871818) | `~/.claude/discord-admin.env` | OK | orgiast 1件 | **403** | **403** |
| ClaudeInboxBridge (1508433902518141008) | `~/.claude/orgiast-discord-bot-token.txt` | OK | orgiast 1件 | **403** | **403** |

3体すべて「orgiast のメンバーとしては列挙される」のに、ギルド系・チャンネル系 REST が一律 403。**per-channel overwrite の欠落ではない**（09-17 に 200 だった tanom-bridge が 403 に戻っている＝回帰）。したがって:

- **「clawd-connector で権限を付与する」経路は現状そもそも通らない**（付与する側も 403）。権限付与スクリプトを走らせても 403 で失敗する。
- 原因の切り分けは**未確認**: ギルドが Discord 側で quarantine されているのか、3体に共通のギルド単位制限が入ったのかは、人間の Discord クライアントでギルドが正常に見えるかを確認するまで断定できない。確率表現もしない。

**次の一手（読み取り優先）**: ①人間の Discord クライアントで orgiast ギルドと対象2chが見えるかを kim に1回だけ確認（見えないならギルド側障害、見えるなら bot トークン側）②見える場合のみ `tools/discord-admin-token-install.mjs` で管理者トークンを再取得して再照会。**チャンネル権限付与は原因が確定するまで実行しない。**

ローカルの管理者トークンの正本は **`~/.claude/discord-admin.env` の `DISCORD_ADMIN_BOT_TOKEN`**
（`tools/discord-admin-token-install.mjs` が据える）。`vercel env pull` は sensitive を伏せ字で返すので
そこからは復元できないし、auto mode classifier に [Credential Materialization] で止められる。
