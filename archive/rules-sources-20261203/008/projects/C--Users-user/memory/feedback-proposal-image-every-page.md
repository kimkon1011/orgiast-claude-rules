---
name: feedback-proposal-image-every-page
description: 企画書・提案書は全ページに写真・画像を最低1枚入れる（表紙・会社概要・表のページも含む）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7ff8a799-95d3-4908-82df-340d883b1e11
  modified: 2026-11-18T10:40:05.568Z
---

企画書・提案書を作るときは、1ページにつき画像を必ず1枚以上入れる。表紙・会社概要・料金表のページも例外にしない。画像はページの内容に合う実写調のものにし、生成画像には「イメージ（AI生成）」と注記する。

**Why:** 2026-11-18、270114KOK 国際メディア様の企画書が13ページ中12ページ写真なしだった。kim の言葉は「画像がもっとたくさん入ってるといい」「今後作る企画書は画像を必ず1枚1ページ入れるとルール化」。
**How to apply:** /design-deck の pages.json を作る段階で、全ページに image 要素または visualBrief を入れる。BUILD-REPORT の採用方式に「写真なし」が1行でもあれば完成扱いにしない。pipeline のゲート化は Codex に委譲済み（2026-11-18）。関連: [[feedback-proposal-with-estimate-when-asked]] [[project-kokusai-media-270114kok]]

## 索引の要約
- 表紙以外写真なしで kim 指摘・pipeline ゲート化を委譲（2026-11-18）
