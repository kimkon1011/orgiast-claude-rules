---
name: feedback-external-state-recover-from-own-db-raw
description: 外部APIに一覧取得APIが無くても、自社DBに保存した raw イベントから外部の接続状態を復元できる。user に聞く前に必ず DB を見る
metadata:
  node_type: memory
  type: feedback
  originSessionId: 29c83a97-4b09-49b9-a309-3cdfbba67e15
  modified: 2026-10-02T13:38:53.136Z
---

外部サービスの「どこに繋がっているか／どこに参加しているか」を調べるとき、**外部APIに一覧取得APIが無い = 調べられない、と結論してはいけない**。自社の webhook / 同期処理が受信イベントを `raw` カラム等に丸ごと保存していることが多く、**そこを select すれば実際の接続先が復元できる**。

**Why:** 2026-10-02、LINE公式アカウント「オージャスト金(読取専用)」がどのグループに参加しているかを調べた際、「LINE Messaging API に参加グループ一覧APIは存在しない」で思考を止め、kim に「ラハイナPJに招待してください」と手作業を依頼した。実際には **9/16 から参加済みで130件蓄積されていた**。`channel_messages.raw`(jsonb、webhookイベント全体) の `source.groupId` を select するだけで、13グループ全部が判明した。kim から「なぜ発見できなかったのか。ユーザーの手間がかからないようにしてください。Claude code の効率よりも優先して」と指摘された。

同時に「グループ名は Messaging API では取得できない」とも誤断定していたが、`GET /v2/bot/group/{groupId}/summary` が `groupName` を返す。**APIの不存在を宣言する前に、該当サービスのリファレンスを実際に引くこと。**

**How to apply:**
1. 外部サービスの接続状態・参加状態・設定値を調べるとき、**まず自社DBの受信ログ(`raw` / `payload` / `events` 等の生JSONカラム)を select する**。外部APIを探すのはその後。
2. 「〜というAPIは存在しない」は**実際にリファレンスを引いてから**書く。引いていないなら「未確認」と書く([[feedback_prove_necessity_before_asking_user]])。
3. 外部の状態について user に聞く前に、必ず「自社DBに痕跡が残っていないか」を1回調べる。これを飛ばして手作業を頼んだら事故として扱う([[feedback_handoff_regret_root_cause_every_time]])。
4. Claude 側の探索コストを惜しんで user に投げるのは禁止。**user の手間 > Claude の効率**（kim 2026-10-02 再厳命、[[feedback_minimize_user_work_absolute]]）。

関連: [[feedback_never_handoff_doable_work]] / [[feedback_max_automation_minimum_handoff]]
