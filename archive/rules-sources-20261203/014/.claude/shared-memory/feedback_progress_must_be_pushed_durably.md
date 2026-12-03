ルールの正本は https://github.com/kimkon1011/orgiast-claude-rules の RULES-MASTER.md です。
本文の追加・修正は正本だけに書き、各所の指示ファイルは正本を読む案内だけにします。

---
name: feedback-progress-must-be-pushed-durably
description: kim が「進捗どう？」と聞く時点で失敗。複数日にまたがる自動処理は、セッション外で動く仕組み（Windowsタスク等）から成功も含めた定期報告を Discord DM で送る。セッション内の Monitor/CronCreate は進捗報告の手段にならない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 90a94a2b-6335-4f5f-8feb-89bd64a53e8b
  modified: 2026-11-11T04:12:25.849Z
  count: 6
  status: PROMOTE
---

kim が「進捗どう？」と聞くこと自体が手間。聞かれる前に届く仕組みを、作業の一部として最初から入れる（2026-10-26 kim 指示「以前から依頼しているのになぜ実装されないか」）。

**Why:** LINE 自動取り込みで、①見張りを Monitor/CronCreate（セッションを閉じると消える）だけに頼り、「完了」と判断した時点で止めた ②残した Windows の毎時監視は36時間異常でしか DM しない設計で、30時間起動ゼロでも沈黙 ③成功報告がゼロ ④手動 Start-ScheduledTask で「動いた」と判定し、RunOnlyIfIdle による予定起動の失敗を見逃した。

15. 2026-11-12: PR #1923 はマージされたが本番に反映されていなかった。本番の場所 nightly-repo が、別セッションの開発用ブランチ切り替えと、救出処理の commit 時の git ETIMEDOUT（120秒）のため、rescue ブランチで dirty のまま止まっていた。main の同期は 11/11 10:39〜11/12 06:00 の約19時間止まっていた。**「マージ済み」は完了ではない。本番の場所（スケジュールタスクの実行パス）のファイルに変更が入ったことを grep で読み戻し、dry-run を実行するまでを完了とする。** さらに、方式を切り替えたときに古い方式の失敗回数が新しい方式の判定に混ざり、11セッションが再開されないまま止まっていた。
