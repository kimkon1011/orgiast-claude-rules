---
name: feedback-secretary-dispatch-via-individual-dm
description: 秘書チームへの依頼配信は Bot の個別DM（案B）で行う。Discord のグループDMには Bot が入れないため使えない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 252d8196-f206-4c06-ad4a-2b5473773f5e
  modified: 2026-09-30T08:22:09.884Z
---

秘書チームへ依頼を自動配信するときは、**Discord Bot からの個別DM（send_dm）** を使う。kim が 2026-09-30 に案Bとして採用を決定。グループDM のチャンネルID を渡された場合も、そこへは送れない。

**Why:**
Discord の仕様上、Bot はグループDM（channel type 3 / GROUP_DM）に参加も追加もできない。公式ドキュメントの Group DM Add Recipient は `access_token`（"access token of a user that has granted your app the `gdm.join` scope"）を要求しており、Bot トークンでは実行できない（https://docs.discord.com/developers/resources/channel ）。実測でも `GET /channels/<グループDMのID>` は Bot トークン2本とも **403 (code 50001 Missing Access)** を返した。

`DISCORD_USER_TOKEN` を設定すればユーザートークン経路（コネクタに実装済み・本番未設定）で投稿できるが、これはセルフボットに該当し Discord の Platform Manipulation Policy が禁止している。失敗時に失うのは kim の Discord アカウント全体（秘書チーム・責任者・倉庫グループの運用が一斉に止まる）なので、**kim の明示指示がない限り有効化しない**。

**How to apply:**
- 秘書チームへの依頼は `mcp__claude_ai_Discord__send_dm` で各メンバーへ個別送信する。Bot は同じサーバー（guild 715211007307284530 = orgiast）にいるユーザーへ DM できる。
- 返信は個別DMに分散するので、回収してから kim へまとめて報告する（グループスレッドのようには集約されない）。
- 依頼文には必ず**何タスクか**を書く（1タスク=300円=15分、時給1,200円換算。10分でも最小単位の1タスク、30分なら2タスク）。
- グループDMのチャンネルIDを渡されたら、403 の理由を説明して個別DMへ切り替える。「招待し直せば入れる」という提案はしない。
- 関連: [[feedback-always-pair-id-with-name]] / [[feedback-minimize-user-work-absolute]]
