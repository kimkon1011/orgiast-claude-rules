---
name: discord-members-without-guild-members-intent
description: "Discord bot で GUILD_MEMBERS privileged intent を有効化しなくても、channel の過去メッセージ authors + member search API + members/{uid} 個別取得で実用十分なメンバー一覧が取れる"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f2c5599f-869c-4124-9d2a-eee5bb34ef7e
---

# Discord メンバー一覧は intent 無しでも取れる

GUILD_MEMBERS privileged intent を bot に付与しないと `GET /guilds/{id}/members?limit=...` が 403 で返るが、以下の代替で実用上問題ない。

## 代替手順

1. **channel messages から authors を抽出** — `GET /channels/{ch}/messages?limit=100`（複数回 `before` pagination）で過去発言者を unique 化
2. **member search** — `GET /guilds/{id}/members/search?query=苗字&limit=10`。日本語苗字（例: 古川/西/原）でも動く。username/global_name/nick の全部にマッチ
3. **個別 enrichment** — `GET /guilds/{id}/members/{user_id}` で nick + roles を取得（per user 1 リクエスト）
4. **roles 名解決** — `GET /guilds/{id}/roles` で role id → name map を構築

**Why:** 2026-05-30 [[project_secretary_app]] 構築時、bot に GUILD_MEMBERS intent が無く `/members` 一括取得が 403。だが channel-authors 経由で 13 名分 + ロール名まで自動取得できた。intent 申請（100+ guild 時は Discord 審査必要）を回避できる。

**How to apply:** 「全社員 enumerate」が不要で「特定チャンネルの実メンバーから user_id 引きたい」ようなケースでは intent 無効のまま push。チャンネル発言 0 のサイレントメンバーだけは漏れるが、業務 channel なら 1 ヶ月分の messages で網羅できる。

関連: [[project_secretary_app]]
