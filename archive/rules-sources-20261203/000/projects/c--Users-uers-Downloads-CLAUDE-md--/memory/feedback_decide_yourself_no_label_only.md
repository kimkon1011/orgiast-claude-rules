---
name: feedback_decide_yourself_no_label_only
description: Claude が決められる判断（過去の決定あり・支払い/同意不要・取り消せる）は聞かずに進めて報告。ラベル（B案・①・案A）だけで指さず中身を書く。全プロジェクト・全PC・全アカウント（kim 2026-10-28）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 171533c9-8068-482f-b865-3790d57e18d5
  modified: 2026-10-28T09:36:32.438Z
---

kim に判断を返すとき、「B案」「①」「案A」「前回の案」のようなラベルだけで書かない。ラベルを使うなら同じ文の中に中身を書く。そもそも次のどれかに当たる判断は kim に聞かず、Claude が決めて進め、結果を報告する: (a) kim 自身の過去の決定が memory・決定記録にある (b) 支払い・契約・OAuth 同意・アカウント作成・社外への送信を伴わない (c) 後から取り消せる。

[REDACTED]

**How to apply:**
- 判断を返す前に、memory の project_* と決定記録に kim の過去の決定がないかを先に見る。あればそれで進め、報告に「10/12 の kim の決定（中身）に従って進めた」と中身つきで1行書く。
[REDACTED]
- 全PC配布: orgiast-claude-rules の ONBOARDING.md §1.1 と next-action-gate の NEXT-ACTION-LABEL-ONLY（2026-10-28 に Codex へ実装依頼、PR 経由で setup --converge 配布）。
- 関連: [[feedback_minimize_user_work_absolute]] [[feedback_never_handoff_doable_work]] [[project-orgiast-security-handbook]]
