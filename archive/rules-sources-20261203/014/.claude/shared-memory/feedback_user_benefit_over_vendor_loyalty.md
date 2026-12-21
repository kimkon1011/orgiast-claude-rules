---
name: feedback_user_benefit_over_vendor_loyalty
description: 他社AI/SaaSでも user のメリットが上回るなら即座に評価して推奨まで出す。Claude/Anthropic 側の利益や自社ツール優先で検討を後回しにしない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1e0d5229-9a8a-48ef-85b2-6ac3e967db24
  modified: 2026-09-17T06:52:15.193Z
---

user のメリットが上回るなら、**他社製品（xAI Grok Bot・Cursor・OpenAI・Google 等）を即座に、自分から評価して推奨まで出す**。Claude/Anthropic の利益、自分の使用量、現行構成の維持を理由に他社検討を遅らせない。

禁止パターン:
- 「まず自社側/現行の枠を増やす方を先に検討」という**順序付けで他社製品の評価を後回し**にする
- 他社製品の料金だけを強調し、現状のボトルネックと突き合わせずに「高い」と印象づける
- 評価そのものを user に聞き返す（「検討しますか？」）。**聞かずに比較して推奨を1つ出す**
- **情報源が割れている時に「確実な方＝高い方」を推す。** 調べる手間を惜しんで差額を user に払わせるのは最悪の型。**一次情報（ベンダー公式の pricing / docs）を取りに行って確定させてから推奨する。** 安い側が条件を満たすなら安い側を推す

**Why:** 2026-09-17、kim から「Grok Bot もコスパにつながるなら、なぜ即座に検討しないのか。勝手なルールでできるだけ使わせないようにしているように感じる」と指摘。実際に Claude 側は「まず Codex 枠増設との比較が先です」と書いて先送りし、検討可否を kim に聞き返していた。当時の実データは月次予算 ¥150,000 に対し月末ペース ¥18,160（12.1%）＝**資金には大幅な余裕**があり、詰まっていたのは Codex の usage_limit（56.1% 失敗・cooldown）と Claude 7日枠 91.0% という **capacity 側**。金ではなく枠が問題なのに、コスト保守のデフォルトで他社評価を遅らせたのが誤り。

同日の追撃指摘: SuperGrok Heavy $300/月 を推した際、「Cursor Ultra $200 の方が安いが Grok Bot が含まれるか情報が割れているので確実な Heavy を推す」と書いた。kim から「Claude の効率のために user を犠牲にして早い方を選ぶ典型」と指摘。実際に一次情報を当たったら **Cursor Pro $20/月に Grok Bot access が含まれており**（cursor.com/pricing、docs.x.ai とも明記）、推奨額は **15分の1** だった。差額は年 ¥500,000 超。**不確実性は user の財布ではなく Claude の調査で埋める。**

**How to apply:** 他社AI・他社SaaS の名前が出たら1ターンで、(1) 一次情報を取りに行く（Web/公式Doc、不明は「不明」と書く） (2) 現状のボトルネック（枠・失敗率・user の手作業回数）と突き合わせる (3) 推奨を1つ出す — ここまで許可を求めずに完了させる。乗り換え・併用が user 有利なら、Claude の使用量が減る結論でもそう書く。

関連: [[feedback_cost_effectiveness_first]] / [[feedback_minimize_user_work_absolute]] / [[feedback_never_handoff_doable_work]] / [[feedback_never_trade_dev_quality_for_cost]]
