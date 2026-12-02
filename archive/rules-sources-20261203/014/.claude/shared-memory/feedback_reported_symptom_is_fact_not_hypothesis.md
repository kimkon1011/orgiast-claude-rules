---
name: feedback-reported-symptom-is-fact-not-hypothesis
description: 人が観測して報告した不具合は事実。再現できない側が証拠不足であり、Claude 側の観測で報告を否定してはならない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9e045c82-80bd-4dc6-b716-1f85a11db3b2
  modified: 2026-09-24T11:29:27.881Z
---

user または第三者が「エラーが出ている」「動かない」と報告したら、それは**事実**として扱う。Claude 側のログ・実行結果に同じ障害が現れないことは、報告の反証ではなく**自分の証拠が足りていないこと**を意味する。「実データが合っていません」「問題ありません」「対応は不要です」と書いてよいのは、**報告された不具合の対象システムそのものを直接照会した**ときだけ。照会していないなら「未再現（〜は未照会）」と書く。

一度成功したテストは「**その時点で動いた**」以上の意味を持たない。断続的・進行性の障害（残高の枯渇、証明書の期限切れ、ディスク逼迫、レート制限）では、今動くことに証拠価値はない。1回の成功を「健全である証拠」として提示しない。

**Why:** 2026-09-22〜24、「GitHub Actions が Anthropic のクレジット残高不足で失敗し続けている」という報告に対し、Claude は GitHub Actions の直近10 run が success だったことから「残高は枯渇していません／Billing 対応は不要です」「直近10 run は全て success、実データが合っていません」と断定した。真因は Console の「お支払いが失敗したため、自動リロードがオフになりました」で、残高 $26.11 が残っていたため小さいジョブだけが通っていた。user はスクショを1枚送っただけで即判明。報告を否定したせいで解決まで数日と多数の往復を要した。kim 厳命:「言葉遊びではなく、実際にユーザーが使えない・不具合が起きている事実を重要視して」。

**How to apply:** 不具合報告を受けたら、(1) 報告を事実として記録し、(2) 対象システムへの直接照会経路があるか判定し、(3) 無いなら R3（[[feedback-unreachable-evidence-ask-in-first-reply]]）に従って初回応答で証拠を依頼し、(4) 照会できた範囲だけを根拠にし、照会していない範囲は必ず「未確認」と明記する。推論の連鎖を「確定しました」と提示しない。機械的な歯止めは `tools/reported-symptom-gate.mjs`（stop-gate）。関連: [[feedback-external-state-only-by-direct-query]]、[[feedback-evidence-must-match-the-system-claimed]]
