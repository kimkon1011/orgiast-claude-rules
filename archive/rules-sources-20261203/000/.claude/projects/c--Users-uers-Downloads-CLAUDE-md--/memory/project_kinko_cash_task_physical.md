---
name: project-kinko-cash-task-physical
description: Googleタスク「月末に15万円を金庫に入れる」は kim の物理操作で Claude は代行不可。金庫のデジタル実体は存在しない（2026-09-30 実証）。再調査不要
metadata:
  node_type: memory
  type: project
  originSessionId: 2026-09-30-auto-session
  modified: 2026-10-01T16:11:07.030Z
---

Googleタスク「月末に15万円を金庫に入れる」（listId=MDkxMTU2NDkyOTMwNTkxNDExODI6MDow, taskId=NXdUeFFfcFJjMW5yVDM5eQ, due=2026-09-30）は **現金を金庫へ入れる物理操作**であり、auto-session では完了できない。

**Why（2026-09-30 実測・これ以上の検索は不要）**: Drive 全体を `files.list` で検索しても「金庫」にヒットするのは物理の手掛かりだけ（写真 `1570_金庫.jpg`、Sheet `東邦1階金庫のかぎの場所`、Doc `東邦鋼業二階金庫の鍵`、取引先の信用金庫名）。残高・実行手段のデジタル実体は無い。会計側には `金_立替経費集計（現金帳）第21期`（owner=keiri.orgiast@gmail.com）があるが、本タスクとの関連は未実証。

**How to apply:**
- 再びこのタイトルで回ってきたら、**再調査せず** `~/.claude/gtasks-skip.json` の titles に入っているか確認するだけ。入っていれば選択されない（2026-09-30 追加済み）。入っていなければ追加する。
- タスク本体（kim の Google Tasks）には残る。メモに `■ kimの残り: …` を書けば `gtasks-pending-notice.mjs` が拾って kim のダイジェストに出る（skip は digest に影響しない）。
- 同種の前例: 2026-09-05 の「1日に楽天ﾄﾗﾍﾞﾙ・ｳｫﾚｯﾄ購入・15万円を金庫に」も物理タスクで done にできず終了（runs/2026-09-05-1.summary.md）。
- 2026-10-02: 「1日に楽天ﾄﾗﾍﾞﾙ」系（月次・毎月1日の繰り返し）も skip.titles に追加済み（needle=`1日に楽天ﾄﾗﾍﾞﾙ`）。以後このタイトルは無人消化で拾われない。メモに `■ kimの残り` 追記済み。
- 2026-10-02: 「空也もなか買う」（実店舗購入・銀座6丁目。notes は位置メモ 35.669466,139.764250）も同種の物理タスク。skip.titles に needle=`空也もなか` を追加し、メモに `■ kimの残り` 追記済み（runs/2026-10-02-2.summary.md）。
- 2026-10-02: 「中庭倉庫のネズミのところにベビーガードを設置する」（listId=cDBhQWl2ancyQXR1RFk4aA, taskId=c212MHdid004N0RHYzdRUQ。出典=Keepメモ「ミーティングしながらやること」）は**現地設置の物理作業**。skip.titles に needle=`ベビーガード` を追加し、メモに `■ kimの残り` 追記済み（runs/2026-10-02-3.summary.md）。設置は代行不可だが、ベビーガードの選定・購入は Claude が可能。
- 関連: [[project_dental_appointment_task]] [[feedback_gtasks_tool_missing]] [[feedback_handoff_regret_root_cause_every_time]]
