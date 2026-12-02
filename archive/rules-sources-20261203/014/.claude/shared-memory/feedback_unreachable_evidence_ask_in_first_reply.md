---
name: feedback-unreachable-evidence-ask-in-first-reply
description: 自分では確認できない場所があるなら、見える場所を調べ尽くす前に、初回応答で証拠を依頼して調査と並行させる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9e045c82-80bd-4dc6-b716-1f85a11db3b2
  modified: 2026-09-24T11:29:43.437Z
---

調査対象に **Claude からは到達できない箇所**（ブラウザログイン必須の管理画面、物理機器、他人のアカウント配下のリソース）が含まれるとわかった時点で、その証拠（スクショ・画面の数値）を **最初の応答で** 依頼する。見える場所を網羅してから最後に依頼するのは禁止。依頼と自力調査は並行させる。

「API が無いので確認できません」は、そこが問題ではないことの根拠には**ならない**。到達不能はむしろ「**そこだけ空白のまま結論を出す危険がある**」という警報として扱う。

**Why:** 2026-09-22〜24 の Anthropic クレジット残高事故。Console はブラウザ専用で API が無いことを理由に「Claude からは触れません」と述べ、代わりに GitHub と Vercel を数時間かけて網羅した。真因は Console 画面の支払い失敗バナーで、user にスクショを1枚頼めば初回で終わっていた。到達不能を「確認不可」で片付け、依頼に変換しなかったことが数日の遅延を生んだ。これは user の手作業を増やさない原則とも矛盾しない — スクショ1枚の方が、数日の往復より user のコストは圧倒的に低い。

**How to apply:** 応答に「アクセスできません／代行できません／API が無い」と書くときは、**同じメッセージの中に**具体的な取得依頼（どの URL のどの数字を、スクショで）を必ず併記する。次ターンに回さない。機械的な歯止めは `tools/reported-symptom-gate.mjs` の UNREACHABLE-EVIDENCE チェック。関連: [[feedback-reported-symptom-is-fact-not-hypothesis]]、[[feedback-prove-necessity-before-asking-user]]
