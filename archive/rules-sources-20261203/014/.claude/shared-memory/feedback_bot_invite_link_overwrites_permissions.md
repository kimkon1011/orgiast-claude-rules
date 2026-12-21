---
count: 2
name: feedback_bot_invite_link_overwrites_permissions
description: 既に参加済みの Bot に権限を絞った招待リンクを踏ませると、管理ロールの権限が上書きされ Administrator が消える(2026-10-15 clawd-connector で実害)
metadata:
  node_type: memory
  type: feedback
  originSessionId: cbec9ba7-2df3-49d9-bab8-7ead056d6a95
  modified: 2026-10-16T23:53:16.352Z
---

2026-10-15、存在しない「別サーバー」に招待するつもりで `permissions=274877975552`（閲覧・送信・履歴・スレッド送信）の clawd-connector 招待リンクを 管理者 に渡した。管理者 は orgiast サーバーを選んで認証し、**既に参加済みの Bot の管理ロール（managed role 1511687036413677648）の権限が 274877975552 に上書き**され Administrator を喪失。private チャンネルが 403 になり、自動返信ボットは scanned 25→2・errors=6 のまま `ok=true` を記録し続け（沈黙 failure）、倉庫Q&A BOT も停止。w018-PC から報告が来るまで気づかなかった。

**Why:** Discord の OAuth で bot を再認可すると、そのサーバーの bot 管理ロールの権限は招待リンクの `permissions` 値で置き換わる。権限を「足す」操作ではない。
**How to apply:**
- 既存 Bot の招待リンクを作るときは、必ず現在の権限値（`GET /guilds/{g}/roles` の managed ロール）以上を指定する。clawd-connector は `permissions=8`（Administrator）。
- そもそも「#名前 › 💬」は DM 内メッセージへのリンクで、サーバー招待は不要だった（[[discord-group-dm-read-via-uia]]）。
- 自動返信の run.log は errors>0 でも ok=true になる。errors が続いたら 管理者 に DM する監視が要る（[[project_discord_autoreply_bot]]）。
