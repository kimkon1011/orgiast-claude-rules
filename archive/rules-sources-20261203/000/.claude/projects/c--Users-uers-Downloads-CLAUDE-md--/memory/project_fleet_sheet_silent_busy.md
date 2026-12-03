---
name: project-fleet-sheet-silent-busy
description: 改善ループの「最終報告が古い」は誤報だった。GAS status 更新が 03:15 の集中で busy(HTTP200) を返し、送信側は HTTP しか見ず、poller が出力を捨てる3段の沈黙。PR #345 で再送・ログ・自己修復。「計測不能」3台は 8/19 以降無報告で現地起動が必要
metadata:
  type: project
  originSessionId: ecc75d9f-a8cd-47fe-9da4-a54e6ad9c451
  modified: 2026-09-10T11:24:50.912Z
---

kim「この計測不能などの問題は解決しようとしてるのかな」(2026-09-10)。調べたら**誰も追跡しておらず**、報告文を出す仕組みだけ毎朝 07:20 に動いていた。中身は2種類。

## 「最終報告が古い」kim-PC / nishi-PC = 誤報
- 両 PC は生きていて Discord「日次設定チェック」は毎朝 03:15 に届いていた。失われたのは**シートへの status 送信だけ**。
- 3段の沈黙: ① GAS `WebApp.gs` の status upsert が `tryLock(20000)` 失敗で `{ok:false,status:503,error:'busy'}` を返すが ContentService なので **HTTP は 200** ② `fleet-sheet-report.mjs` の `post()` が `response.ok` しか見ない ③ `fleet-poller.ps1` が `*> $null` で出力を捨てる。
- 03:15〜03:20 に kim/nishi/kimko × 4 リクエストが同じ GAS に集中する時間帯だけ起きる。手元で同じコマンド（NonInteractive・cwd System32）を流すと必ず成功する＝**再現は時間帯依存**。
- 改善ループは kim に「kim-PC を確認して」と投げたが、同じ PC の fleet-agent が 15 分ごとに動いており自分で再送できた。
- 修正 PR #345: 本文 ok:false/5xx/timeout を失敗判定し3回再送 + `logs/fleet-sheet-report.log` + ラベルハッシュ jitter 0〜4分 / poller の出力を `logs/fleet-poller.log` へ / stale_report は自機→直接再送、他機→`fleet-directive-send --push`、24h 後も古い時だけ人へ。

## 「計測不能」3台（百瀬かなうのMacBook Air / owner-PC / macBook）
- 8/19 の webhook 削除以降一度も報告が無い（livenessState=報告実績なし）。**遠隔では直せない**。その PC で Claude Code を1回起動すれば keyserve が鍵を配って復帰。PR #345 で報告文にこの意味を書き ④ に載せるようにした。

## 教訓
- GAS Web App は失敗を HTTP 200 で返す。**クライアントは必ず本文の ok を見る**。[[feedback_delegation_paths_fail_silently]]
- `*> $null` / `catch {}` で夜間ジョブの出力を捨てると、障害が数日「人への依頼」として kim に届く。
- `fleet-directive-send.main()` は `--push` が無いと nightly-repo 内に書くだけで（次回 reset --hard で消える）どの PC にも届かない。Codex 実装1回目はここを落としていた＝**配布経路まで含めてレビューする**。
- reportedAt は実行時刻ではなく cost-loop-state.json の `t`。鮮度判定はこれに依存する。

関連: [[project_fleet_status_sheet_sync]] [[project_fleet_liveness_classification]] [[project_fleet_pc_reconciliation]] [[project_cost_work_loop]]
