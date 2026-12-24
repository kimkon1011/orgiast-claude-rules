---
name: feedback_discord_channel_id_never_ask_user
description: Discord のチャンネルIDは user に調べさせず、クラウド台帳の Discordチャンネル タブから CLI で引く（全PC共通・2026-08-31 kim 厳命）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b24fd901-3c41-4844-bf93-0725ccd74f39
  modified: 2026-08-31T02:39:00.322Z
---

Discord のチャンネルIDが必要になったら、**user に「開発者モードでコピーして貼って」と依頼しない**。全PC共通で:

```
node ~/orgiast-claude-rules/tools/discord-channel-id.mjs "<チャンネル名の一部>"
```

1件なら ID だけ stdout。複数なら候補（ID/名前/カテゴリ/用途）を出して exit 1（黙って先頭を採らない）。`--json` / `--exact` / `--all` / `--refresh` あり。
取得元はクラウド台帳の `Discordチャンネル` タブ（[[project_cloud_ledger_discord_tab]]）で、**Bot トークン不要**＝どのアカウントのPCでも動く（`~/.claude/fleet-sheet.env` は keyserve が全PCへ配布済み）。
台帳に無い新設チャンネルは kim 機の夜間バッチが翌朝までに載せる。急ぐなら `--refresh`（Bot トークンを持つPCのみ）。

**Why:** 2026-08-31 kim 指示「ほかのアカウントのパソコンもすべて、今後はこの Discord からチャンネルIDをひっぱってきて、ユーザーに取得させないようにして」。ID を人に調べさせるのは [[feedback_minimize_user_work_absolute]] 違反で、しかも手打ちで取り違える。

**How to apply:** チャンネルIDが要る作業（webhook 設定・通知先指定・MCP の channel_id 引数など）では、まず上の CLI を叩く。候補が複数のときだけ user に「どれ？」と**名前で**選ばせる。ID そのものを聞かない。
