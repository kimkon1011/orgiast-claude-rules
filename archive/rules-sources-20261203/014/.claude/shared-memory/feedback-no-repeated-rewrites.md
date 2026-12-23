---
status: PROMOTE
name: feedback-no-repeated-rewrites
description: Stop hook に差し戻されるたびに同じ長文を全文再送し、管理者 に「何回も同じチャットを繰り返し送るのやめて」と言われた(2026-10-29)
metadata:
  node_type: memory
  type: feedback
  originSessionId: b53194cb-f99c-4190-a875-e1ad94289ca4
  modified: 2026-10-29T04:31:36.985Z
  count: 3
---

Stop hook（next-action-gate・external-state-claim-gate・past-log-search-gate など）に差し戻されるたびに、ほぼ同じ長文の報告を全文書き直して送り続け、管理者 に同じチャットが10回以上届いた（2026-10-29 DMM振込明細の件）。

**Why:** 書き直した応答は毎回 user の画面に表示される。ゲートを通すための書き直しで user の画面を埋めると、user の時間を奪う。§1.1 の「user の手間を減らす」に反する。

**How to apply:**
- 手渡しを含む最終報告は、各ゲートの要件（[手渡し判定]・試したこと→結果・本人しかできない理由・手間監査・手順・成功・【管理者 確認用の全文】・3行フッター）を最初の1回で全部入れて書く。
- 「次に 管理者 がすること:」の行には「、」「,」「・」を1つも入れない（next-action-gate の MULTIPLE_ACTIONS_PATTERN=/[、,，・]/ に引っかかる。「7,920円」の桁区切りのカンマでも止まる）。
- 外部の状態を否定する文（「〜はない」）は、照会したシステム名を [直接照会: X] で添えるか、肯定の形（「入っていたのは〜だけ」）で書く。
- 差し戻しが2回続いたら全文を再送しない。差分だけ直して短く返す。ゲートの誤検知が疑わしければ、ゲート側の修正を別セッションの目的として提案する。

関連: [[feedback-gate-false-positive-prices-attachments]]

- 2026-11-06 再発: Stop ゲート差し戻しで同じ最終まとめを4回再送し、管理者 に「前にも言ったけど絶対にもう止めて」と言われた。差し戻されたら不足要素だけを足した1通で終える。同じ質問の全文を何度も出さない。
