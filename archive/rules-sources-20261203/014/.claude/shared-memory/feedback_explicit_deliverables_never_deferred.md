---
name: feedback-explicit-deliverables-never-deferred
description: kim が「見積・実施計画書も作って」と明示した成果物は、情報が足りなくても「後で作る」に勝手に格下げしない。仮置きを明記したうえで、ブース制作アプリの正規手順（NewCase_register → Phase1_Estimate_generate）で即作る
metadata:
  node_type: memory
  type: feedback
  originSessionId: 37b767df-0da1-4649-923e-1373275d8083
  modified: 2026-11-03T23:59:06.266Z
---

kim が明示した成果物（見積書・実施計画書・提出フォーマットなど）は、依頼内容に未確定の部分があっても**その場で作る**。分からない部分は「仮置き（要確認）」と明記し、確認シートに起票する。「ヒアリング後に作る」へ勝手に格下げしない。

**Why:** 2026-11-04 の件。
- kim の依頼は「今日9時の打合せの準備をして。見積や実施計画書もできていなければつくって」だった。
- Claude は「依頼内容が未確定で、仮の名前で案件登録すると正式データが汚れる」と自分で判断して作らなかった。
- その結果、kim から「見積書と実施計画書ができてないよ」「なぜ一回で作れなかったか」と指摘を受けた。
- 実際には、アプリの正規手順で問い合わせの本文から見積のたたき台を作れた。

**How to apply:**
- 新規の問い合わせを案件化する手順。
  1. `inquiry-lookup` で問い合わせの本文を取得する
  2. コマンドキュー（Drive フォルダ `1W9uuMTPO_rduhD3l2a7eLxuU0bngRjPz`）に `NewCase_register` を投入する（clientName・eventName・area・period。顧客メールと nextMeetingAt は、顧客宛ての下書きが作られるので入れない）
  3. 返ってきた caseId で `Phase1_Estimate_generate(caseId, 問い合わせ本文＋仮置きの前提)` を投入する。見積・実施計画書・ご提出フォーマットが一括で作られる
  4. 準備予定の説明欄にリンクを貼る
- 手順書は `playbooks/新規問い合わせ案件化.md` にある。
- 自分の判断で依頼の範囲を狭めたくなったら、作らない理由ではなく「仮置きで作る方法」を先に探す。
- 関連: [[reference-web-inquiry-form-sheet]]、[[feedback-search-memory-before-external-lookup]]、[[feedback-booth-drive-cmdqueue-enables-live-verify]]
