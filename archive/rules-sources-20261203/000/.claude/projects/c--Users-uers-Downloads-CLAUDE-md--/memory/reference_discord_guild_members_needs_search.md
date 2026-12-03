---
name: reference-discord-guild-members-needs-search
description: orgiast Bot は Discord の全件メンバー一覧が403。名前引きは /members/search を使う
metadata:
  type: reference
---

orgiast の Bot `ClaudeInboxBridge`（application id `1508433902518141008`、guild `715211007307284530`）は、
`GET /guilds/{id}/members?limit=1000`（全件一覧）が **403 `{"message":"Missing Access","code":50001}`** になる。
特権インテント GUILD_MEMBERS が有効化されていないため。2026-09-06 実測。

同じ Bot トークンで **`GET /guilds/{id}/members/search?query=<名前>&limit=10` は 200**（日本語の氏名でもヒットする）。
`/users/@me` と `/guilds/{id}` も 200。

**How to apply:** 「表示名 → Discord user ID」を引く実装は、全員を取ってローカル照合する設計にしない。
必ず search エンドポイントを使い、前方一致なので当たらない時は問い合わせを段階的に短くする（フルネーム → 姓）。
関連: [[feedback-form-must-dm-submitter-on-done]]
