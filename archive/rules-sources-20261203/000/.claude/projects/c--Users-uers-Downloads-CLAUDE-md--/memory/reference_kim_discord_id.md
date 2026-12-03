---
name: reference-kim-discord-id
description: kim (金功勇) の Discord 識別情報。全プロジェクトの Discord 通知でメンション組込に使用
metadata: 
  node_type: memory
  type: reference
  originSessionId: 5a9c81b8-9ef8-4f05-b687-8a6c0715b11a
---

**Discord User ID**: `715210673642012733`
**Username**: `kimkon.`
**Global Name / Nick**: `金功勇`
**Guild**: orgiast (`715211007307284530`)

## メンション形式

- 個人メンション: `<@715210673642012733>`
- 通知強度を上げたい時: `<@715210673642012733> @here` を併用（kim 曰く **@here 単独だと通知が届かない**ことがあるので、重要通知は両方入れる）

## 注意

- webhook で `<@USER_ID>` や `@here`/`@everyone` を効かせるには、payload に `allowed_mentions: {"parse": ["everyone","users"]}` を必ず設定する（指定しないと文字列としては出るがメンション通知が飛ばない）
- Bot 側の `mcp__claude_ai_Discord__send_message` 等は通常自動で allowed_mentions を組み立てるが、自前 webhook を fetch する場合は手動で設定
