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
[REDACTED]

[REDACTED]

**How to apply:**
- 秘書チームへの依頼は `mcp__claude_ai_Discord__send_dm` で各メンバーへ個別送信する。Bot は同じサーバー（guild 715211007307284530 = orgiast）にいるユーザーへ DM できる。
- 返信は個別DMに分散するので、回収してから kim へまとめて報告する（グループスレッドのようには集約されない）。
- 依頼文には必ず**何タスクか**を書く（1タスク=300円=15分、時給1,200円換算。10分でも最小単位の1タスク、30分なら2タスク）。
- グループDMのチャンネルIDを渡されたら、403 の理由を説明して個別DMへ切り替える。「招待し直せば入れる」という提案はしない。
- 関連: [[feedback-always-pair-id-with-name]] / [[feedback-minimize-user-work-absolute]]
