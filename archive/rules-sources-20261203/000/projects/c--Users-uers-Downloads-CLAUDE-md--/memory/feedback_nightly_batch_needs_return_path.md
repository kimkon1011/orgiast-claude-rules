---
name: feedback_nightly_batch_needs_return_path
description: 非同期処理へ落とす判断は「結果が依頼主へ戻る導線」まで作って初めて成立する(夜間バッチが2ヶ月間ほぼ未使用だった真因)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d3db4495-ed45-49f6-8da7-471a279ee91d
  modified: 2026-08-19T06:18:42.837Z
---

作業を非同期(夜間バッチ・キュー・cron)へ落とす時は、**実行が動くことと、結果が依頼主へ戻ることは別問題**。戻り導線が無ければ「非同期に落とす」判断そのものが成立しない。

**Why**: 夜間バッチ(ONBOARDING §2.8.1)を2026-08-19に点検したところ、スケジュールタスク `OrgiastNightlyBatch` は Last Result 0 で正常稼働、off-peak判定(03:00 JST = 18:00 UTC → 窓 UTC16:30-00:30 の内側)も正しく、`batch-run.mjs` の再キュー処理も安全(成功idのみ除去・失敗は残る)だった。**実行系は完璧に動いていた**。それでもキューに積まれた実績は通算4件で全部テストプロンプト(`1+1`/`2`/`custom_id検証用テスト`)＝実務では一度も使われていなかった。真因は `results-<日付>.jsonl` に書いて終わりで**読む仕組みがゼロ**だったこと。「結果は翌朝返します」と案内しながら返す相手がいなかった。

**How to apply**:
- 非同期経路を作る/使う時は「実行」「記録」に加えて**「次に人が見る画面へ出す」まで**を1セットで設計する。出口の無いキューは作らない
- 判定を強制する hook があるか確認する。委譲判定(§1.18)は `delegation-gate.ps1` で強制されているが、夜間判定には強制が無く自己申告のみ＝実際に守られていなかった。ルールに書いただけでは運用されないと考える
- 「機構は動いているか」を聞かれたら、プロセスの生存確認で終わらせず**通しで1件流れた実績があるか**を数える。実行ログが緑でも利用実績ゼロなら機能していない
- 対処: SessionStart の additionalContext に未報告結果と保留件数を出す処理を `tools/cost-loop.ps1` へ追加し、PR #13 で配布へ回した(既読は `~/.claude/.batch-results-seen`)

関連: [[project_cost_work_loop]] [[feedback_api_cost_optimization]] [[feedback_execute_verify_before_done]] [[feedback_delegation_gate_enforcement]]
