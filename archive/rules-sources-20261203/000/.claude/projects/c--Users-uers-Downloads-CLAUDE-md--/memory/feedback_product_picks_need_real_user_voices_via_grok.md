---
name: product-picks-need-real-user-voices-via-grok
description: 商品・方法を選ぶときは宣伝記事を根拠にせず、X・YouTube・知恵袋・低評価レビューの使用者の声で効果を精査する。X/YouTube は Grok（x_search）で、user に聞かず自動で行う
metadata:
  node_type: memory
  type: feedback
  originSessionId: fe31e35e-42bb-4c6a-b078-9b75b7283603
  modified: 2026-11-16T11:09:04.055Z
---

買い物リスト・商品推薦・対策の選定では、価格や仕様だけで選ばない。**実際の使用者の声（X の投稿、YouTube の動画とコメント、Yahoo!知恵袋、通販の低評価レビュー、5ch、個人ブログ）で、本当に効果が出ているかを精査してから**出す。メーカー・販売店・駆除業者・まとめサイトの宣伝記事は根拠にしない。効いた声と、効かなかった・突破された・かじられた声の両方と出典 URL を付け、見つからなければ「見つからなかった」と書く。

X と YouTube の調査は **Grok（xAI の x_search / web_search、`tools/grok-research.mjs`）で行う。user に「調べ直してよいか」を聞かない**（2026-11-16 kim 指示「わざわざユーザーに確認せずとも今後は自動で」）。

**Why:** 2026-11-16 東邦ハイツのネズミ駆除の買い物リストを、仕様と価格で選んだまま渡した。kim から「忌避一番プロのように、使用者の本当の声で効果が出ているものを選んで」と指摘された。Web 検索ツールは X・YouTube を直接読めず、Gemini は前払い残高切れ（402）で動かなかった。Grok の経路が使えると知っていれば最初から使えた。

**How to apply:** 商品・工法・サービスの推薦を出す前に `node tools/grok-research.mjs --question-file <質問>` を走らせ、結果を表（効いた声／効かなかった声／URL）にして提示する。Grok が落ちたら別の経路（WebSearch の個人ブログ・知恵袋）で補い、未検証の項目は「未検証」と明記する。X 投稿 1件の本文取得は [[reference-x-post-read-via-grok]]。
