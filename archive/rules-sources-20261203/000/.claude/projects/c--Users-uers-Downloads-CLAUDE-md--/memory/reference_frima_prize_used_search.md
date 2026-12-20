---
name: reference-frima-prize-used-search
description: 中古の安い物を探す時はフリプラ(frima-prize.com)で横断検索する（kim指定 2026-09-26）
metadata:
  node_type: memory
  type: reference
  originSessionId: 3c1737ab-99f4-4e4e-85b0-8d588c300928
  modified: 2026-10-10T06:00:40.162Z
---

中古品・安い物を探す依頼では、まずフリプラ https://frima-prize.com/ を使う（kim 指定 2026-09-26、東邦の中古PC購入時）。

- メルカリ・ラクマ・ヤフオク・Yahoo!フリマ・ジモティー・Amazon・楽天などを横断検索して価格比較するサイト。購入は各サイトで行う
- 検索URL: `https://frima-prize.com/price-compare?keyword=<語>`（語はURLエンコード、空白は `+`）
- 絞り込み: AND/OR、価格上限・下限、販売中/売り切れ、割引率、サイト選択
- 渡し方: 型番で検索語を作り、上のURLにしてクリックできる形で渡す。「ジャンク」「本体のみ」などを出品ページで見分けるための確認項目も一緒に書く

- **Claude が中身を読むとき**: WebFetch は不可（結果を JS で描画するため空＋「リクエスト制限」表示しか取れない）。`node ~/.claude/tools/frima-search.mjs "<型番>" --min <下限> --exclude ジャンク,部品 --limit 15` を使う（内部の JSON API `GET /price-compare/search-shop?keyword=..&shop=..` を逐次で直接叩く。shop 値: yahoo=ヤフオク, mercari, rakuma, paypayfrima, yahoo_shop, rakuten, amazon, jmty, kakaku。`--json` あり。2026-10-10 実測で8サイト取得成功）
- 部品（キャディ・HDD・メモリ）が大量に混ざるので、本体を探すときは `--min` で下限を必ず付ける

**Why:** kim が中古購入の定番の入口として指定したため。2026-10-10 に WebFetch でフリプラが読めずに Yahoo!ショッピングだけで探してしまい、kim から「フリプラ使った？」と指摘された。
**How to apply:** 中古PC・モニター・備品などの「安く買いたい」依頼では、専門店（ドスパラ等）より先にフリプラの検索リンクを出す。関連: [[project-toho-used-pc-purchase]]
