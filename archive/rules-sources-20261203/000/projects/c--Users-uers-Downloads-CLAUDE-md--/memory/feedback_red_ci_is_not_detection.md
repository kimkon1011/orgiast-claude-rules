---
name: feedback_red_ci_is_not_detection
description: CI が赤いだけでは障害は検知されない。通知が無い定時ジョブは壊れたまま何日も放置される
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2a77161f-ede0-404d-96fc-604a951f81fd
  modified: 2026-09-20T09:10:55.548Z
---

定時実行ジョブに **能動通知が無いなら、exit 1 で赤くしても検知手段として機能しない**。

2026-09-20 実測: aujust-sales-automation の「PRONI (アイミツ) leads sync」は 2026-09-11 から 09-20 まで **9日間・定時実行10回中8回 failure** だったが、誰も気づかなかった。GitHub Actions の run 一覧は赤かったが、誰も見ていない。発見のきっかけは夜間バッチが出した「明日の推奨アクション」で、障害発生から9日後。

**Why:** 赤/緑は「見に行った人にだけ」伝わる。無人運転しているジョブは定義上誰も見に行かない。終了コードは自動復旧の制御には要るが、人間への通知経路ではない。

**How to apply:**
- 定時ジョブを作る・直す時は、終了コードの設計と**同時に通知経路**を入れる。通知が無いジョブは「壊れても気づかない」と明示して設計をやり直す。
- 通知は重大度で宛先を分ける。全員への `@here` を全ケースに付けると数日で無視されるようになり、通知が無いのと同じになる（PRONI では 全失敗=チャンネル+@here / 部分失敗=本人メンション / 自動復旧した=DM のみ、に分けた）。
- **「自動リトライで最終的に成功した」ケースこそ通知する**。緑のまま静かに悪化するのを掴む唯一の手段。平常成功時は無音にして通知の価値を保つ。
- 部分失敗を exit 0 に緩める変更をする時は、必ず通知をセットで入れる。緩めるだけだと検知性が純減する。

関連: [[feedback_zero_cost_may_mean_unmeasured]] [[feedback_external_state_requires_direct_query]] [[feedback_ci_only_failure_suspect_bot_protection]]
