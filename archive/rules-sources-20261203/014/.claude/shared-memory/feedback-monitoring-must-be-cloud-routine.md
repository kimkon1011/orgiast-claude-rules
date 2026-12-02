---
count: 2
name: feedback-monitoring-must-be-cloud-routine
description: 定期監視・進捗確認は「聞かれて動く」ではなくクラウド常駐ルーチン(RemoteTrigger)でプッシュ化する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 14411e34-fc72-41a2-be99-2669bf299cea
  modified: 2026-10-29T10:15:39.877Z
---

継続監視・定期進捗確認の依頼は、セッション内 `/loop`（ScheduleWakeup）だけで済ませない。**claude.ai のクラウド常駐ルーチン（RemoteTrigger）にして、要対応がある時だけ自動でプッシュ通知する形**にする。

**Why:** NF民泊売却の監視をセッション内 `/loop` だけで回していたため、セッションを閉じると止まり、pull型（管理者が「進捗どう？」と聞いて初めて確認）になっていた。管理者 から「聞くこと自体がuserの手間。以前から依頼しているのになぜ実装されないか原因を調べて対策を」と指摘（2026-10-29）。212coffee・ラハイナは既にクラウドルーチン化済みで、NF民泊だけ変換から漏れていたのが真因。

**How to apply:**
- 「定期的に見張って」「進捗を自動で」「監視して」系の依頼は、まず `RemoteTrigger action:list` で既存ルーチンの有無を確認し、無ければ `action:create` で作る（cron・コネクタ・プロンプト）。セッション `/loop` は補助。
- 作成後は `action:run` でテスト発火し `get_run_log` で実行を確認してから完了とする（§1.4）。
- 通知は「要対応がある時だけ1通」。0件なら無送信（毎朝の無意味通知を作らない）。既存の 212coffee ルーチン（trig_01BF2p9braBgRveeQ9DUdCBG）が良い雛形。
- NF民泊の実体: `trig_01WJZsbVHjDEkBRi7AqoEmto`「NF民泊売却 全チャネル監視」毎日09:***REDACTED***@orgiast.jp宛プッシュ。詳細は [[nf-minpaku-sale]]。
