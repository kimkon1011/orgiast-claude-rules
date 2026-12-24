---
name: feedback_time_gated_script_skips_in_daytime
description: 時間帯ゲート付きの夜間スクリプトは日中に手動実行すると数秒で exit 0 して本体を一切実行しない。これを「動いた」とも「壊れた」とも読んではいけない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: ee634df0-ffd9-4c1b-919a-b07ca4ef0d7a
  modified: 2026-08-31T03:01:19.175Z
---

**時間帯ゲートを持つスクリプトの日中実行は、成功の証拠でも失敗の証拠でもない。**

`tools/nightly-batch.ps1` は先頭で off-peak 判定をして、帯の外なら
`skip:off-peak帯外` を記録して**即 exit 0** する。帯は **16:30–00:30 UTC（＝01:30–09:30 JST）**、
DeepSeek の off-peak 料金に合わせたもの。日中に `Start-ScheduledTask` すると
**7秒で終わって LastTaskResult 0**。14ステップ全部が走ったように見えるが、1つも走っていない。

**Why:** 2026-08-31、`OrgiastNightlyBatch` の配線を張り替えた直後の検証でこれに当たった。
「7秒で exit 0」は [[feedback_exit_zero_hides_nightly_batch_failure]] の型そのものに見えるが、
今回は**仕様どおりのスキップ**だった。逆に「ちゃんと 0 で終わったので配線 OK」と読むのも誤り
——本体は一度も実行されていないので、配線の下流は何も確かめられていない。
どちらに読み違えても検証が成立しない。**ログの `skip:` 行を見るまで判定しない。**

**How to apply:**
- 定期スクリプトを検証する時は、まず**ゲートの有無と条件を読む**
  （`grep -nE 'off-peak|時間帯|IsWorkingHours|Hour -' <script>`）。所要時間が想定より桁違いに短ければゲートを疑う。
- **日中に確かめられるのはラッパ層まで**（同期・対象解決・終了コード伝播）。
  そこは**失敗を注入して**確かめる（存在しない `-Target` → exit 1 / `exit 3` を返す対象 → exit 3）。
- **本体まで含めた確認は帯の中の実走を待つ**。待つと決めたら、次セッションへ
  「どのログのどの行を見れば効いたと言えるか」を1行で残す（例: `makimono-drain / ok` は旧版に存在しないステップ＝決定的証拠）。
- 完了報告に「手動実行して正常終了を確認」と書かない。**何がスキップされたかまで書く。**

[[feedback_scheduled_tasks_must_not_run_from_dev_tree]] [[feedback_exit_zero_hides_nightly_batch_failure]]
