---
name: feedback-permission-rules-claude-adds
description: 許可ルール(permissions.allow)の追加は Claude が settings.json へ直接行い、user に /permissions 操作を頼まない
metadata:
  node_type: memory
  type: feedback
  originSessionId: e24137ce-5063-4b1a-8223-b01fea545d62
  modified: 2026-10-29T12:15:23.611Z
---

許可ルールの追加は Claude が `tools/add-permission-rules.mjs`（または settings.json への直接追記）で行う。user に `/permissions` で貼り付けさせない。本番反映の A グループを入れるかどうかの同意だけを、1回聞く。

**Why:** 2026-10-29、STANDARD-PC-SETUP.md の旧記述「Claude は /permissions を編集しない」に従って15回の貼り付けを頼んだところ、user から「そちらでできるでしょ。他のアカウントでは全部そちらでやってます」と差し戻された。既定が bypassPermissions なので、実際には追記できた（15/15）。

**How to apply:** 手順書に「本人が操作」と書いてあっても、まず Claude 側で最小単位を1回試す。試して成功したら手順書も直す（PR #1289）。関連: [[feedback-user-burden-zero]]

## 索引の要約
- /permissions を user に操作させない。A グループの同意だけ1回聞く
