---
name: feedback-vendor-price-and-schedule-are-selfcheckable
description: 「現行の仕入/レンタル単価」「現物スペック」「案件の工程日程」は user に聞かず、Gmail 全文検索→仕入先サイト→Drive 実施計画書 の順で自分で実測する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f8793738-f5ac-4abf-aeff-cf36ebd44850
  modified: 2026-09-22T09:41:11.893Z
---

見積・購入判断のアドバイスで「レンタル単価と年間使用回数を教えてください」「施工図を確認してください」と kim に手渡したが、直後に自分で全部取れた（2026-09-22 パーソルクロステクノロジー案件・アコーディオンカーテン購入検証）。

実際に取れた経路（この順で必ず先に叩く）:
1. **仕入先・現行単価** → `mcp__claude_ai_Gmail__search_threads` に品名（例「アコーディオンカーテン」）を投げる。請求書転送スレッドに仕入先名が出る（→ 展示会オールレンタル スズヤ と特定）
2. **現物スペックと単価** → 仕入先サイトの商品詳細を WebFetch。スズヤは `suzuya-r.jp/products/detail/{id}` で 価格・寸法・鍵の有無まで公開（→ ¥2,750 / W1000×H1700 / 鍵設置不可）
3. **案件の工程日程** → Drive を `fullText contains '<クライアント名>'` で検索 → 実施計画書スプレッドシートの「Claude_マイルストーン提案」に施工図確定日・搬入日・本番日が入っている
4. **原価・見積の実額** → 同じ実施計画書の「Claude_原価粗利」シート

**Why:** この3つは「kim の頭の中にしかない情報」に見えるが、実際は全部 Gmail と Drive に構造化されて入っている。聞くと往復1回＋kim の想起コストが発生し、しかも記憶ベースなので数字がぶれる。実測の方が速くて正確だった（単価だけでなく「現物は H1700 で鍵なし」という、kim も認識していなかった事実が出た＝提案の結論自体がひっくり返った）。

**How to apply:** 費用対効果・購入可否・仕様妥当性の判断を求められたら、回答を書き始める前に上記1〜4を叩く。「相場は◯◯円程度」と一般論で書くのも禁止（自社の実額が取れるので）。user に残してよいのは支払い決裁と対外的な意思決定だけ。

関連: [[feedback_prove_necessity_before_asking_user]] [[feedback_handoff_regret_root_cause_every_time]] [[feedback_never_handoff_doable_work]] [[feedback_cost_effectiveness_first]]
