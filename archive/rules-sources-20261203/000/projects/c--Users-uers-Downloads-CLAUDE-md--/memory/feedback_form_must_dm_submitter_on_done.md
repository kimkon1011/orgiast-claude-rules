---
name: feedback-form-must-dm-submitter-on-done
description: 不具合・要望フォームは投稿時に開発者+kim へ、完了時に投稿者へ Discord DM を送るのが全社必須
metadata:
  type: feedback
---

kim 厳命（2026-09-06・全アカウント全PC）: 社内アプリの不具合・要望フォームは次の2つを必ず備える。
1. **投稿された瞬間**に「そのアプリを開発した人」と「kim」の**2名**へ Discord DM
2. **対応が完了したら投稿した本人**へ Discord DM で完了報告

**Why:** 出した報告が誰にも届かない／直っても本人に返らないと、社員がフォームを使わなくなり
「社員→kim→開発者」の手動橋渡しに逆戻りするため。§2.11 の「記録だけして誰も気づかない状態を作らない」の続き。

**How to apply:** 新規アプリはこの2つを備えていない状態を「完成」と呼ばない。
開発者IDは `FEEDBACK_OWNER_DISCORD_ID`（インストーラが `~/.claude/orgiast-discord-user-id.txt` から自動で埋める＝userに聞かない）。
投稿者は「通知に埋めた `提出者ID:` → 表示名を Discord で検索」の順で解決し、
**一意に決まらなければ送らず kim に未達を1本報告**（推測で別人にDMしない）。
関連: [[reference-discord-guild-members-needs-search]] [[feedback-minimize-user-work-absolute]]
