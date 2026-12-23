---
name: feedback-site-wording-check-full-crawl
description: 自社サイトの記載有無は sitemap 全ページ＋robots の Disallow まで取得して全文 grep する。主要5ページだけで「記載なし」と言わない（2026-11-10 TAO 実害）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 63ea8a59-c7bf-4dee-bf73-397c91ac933c
  modified: 2026-11-10T02:18:28.443Z
---

お客様が「サイトに〜と書いてあった」と言う時は、event-shop.jp 等の sitemap.xml の全URL（＋robots.txt の Disallow ページ）を curl で落として、関連語（前日・納品日・使用日・利用日・起算・返却日・翌日・レンタル期間・日間料金）で全文 grep してから答える。

**Why:** 2026-11-09 のセッションは商品・FAQ・料金・ガイド・規約の5ページだけ見て「記載なし」と報告した。11/10 に佐藤さんに「絶対見落とさないで」と言われて全174ページを確かめたら、上場の鐘ページ（ipo-bell-1day/1week/1month）に「ご利用日前日のお届け、翌営業日のご返送となります。」があり、LED チューブには「レンタル期間: 会期中(3日毎)」があった。

**How to apply:** 1回目から全ページを調べる。報告には「何ページ中で何を検索したか」と、見つかった近い記載の URL を必ず書く。関連: [[feedback-case-read-handoff-first]]

## 索引の要約
- 主要5ページだけで「記載なし」と言わない。sitemap 全URL＋Disallow を grep（2026-11-10 TAO）
