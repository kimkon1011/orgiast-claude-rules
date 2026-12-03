---
name: feedback_interactive_scheduled_task_silently_skipped
description: Interactiveタスクは未ログオン中のトリガを静かに捨てログすら残さない。無配信は誰にも通知されない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9d5345a7-63eb-4360-bab1-9236f0663f32
  modified: 2026-08-27T08:27:49.538Z
---

Windows タスクスケジューラで `Principal.LogonType=Interactive`（=「ユーザーがログオンしているときのみ実行する」）のタスクは、**トリガ時刻に誰もログオンしていないと起動そのものが静かに捨てられる**。`StartWhenAvailable=True` でも救われない。プロセスが起動しない＝**ログファイルが1バイトも作られない**ため、「ログを読む監視」は異常を検出できず、そのまま無言で1日飛ぶ。

**Why:** 瞑想会自動配信で 2026-08-21 の朝が丸ごと無配信になった。タイムラインは Winlogon 7002（03:59 ログオフ）→ 04:01〜04:05 に OS 更新で複数回再起動 → 06:55 のトリガが未ログオンで消滅 → Winlogon 7001（08:43 ログオン、配信時刻はとうに経過）。セッション失効（既知の障害）とは**別系統**で、しかも毎晩20:00のセッションチェックはログイン状態しか見ないので無配信を検知できなかった。8/27 にログを数えて初めて「8/21 のログだけ存在しない」と気づいた＝[[feedback_notifications_must_carry_new_information]] の裏返しで、**沈黙を正常と誤読した**典型。

**How to apply:**
- 診断: `(Get-ScheduledTask -TaskName X).Principal.LogonType` と、該当日の Winlogon 7001/7002 + System 12/13（起動/シャットダウン）を突き合わせる。`Get-ScheduledTaskInfo` の LastRunTime は「最後に走った日」しか出ないので、飛んだ日は**成果物ファイルの有無**で数える。
- GUI を要らないジョブ（API/DB/同期）は「ユーザーがログオンしていなくても実行する」に変えれば根治する。
- **GUI・実ブラウザ・画面共有・音声を扱うジョブでは絶対にその変更をしない**。非対話セッションではタブキャプチャや音声デバイスが機能せず、「起動はするが無音で配信される」という**より悪い失敗**に化ける。この種は根治できないと認め、(a) OS 更新の自動再起動を業務時間外に固定 (b) 未起動の検知通知、の2段で守る。
- 検知は「ログの中身」ではなく **「今日の成果物ファイルが存在するか」** で判定する。存在しない＝一度も起動していない＝最も見逃されやすい失敗として即通知する。[[feedback_test_upgrade_path_not_just_fresh_install]] と同じく、沈黙を正とするチェックを作らない。
