---
count: 2
name: feedback-event-shop-reply-price-source
description: event-shop 返信下書きの金額は社内返信案＞商品別 price_min。料金ページのカテゴリ要約を流用しない。collect→check を必ず通す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 487d86c3-64ac-455e-9809-11c75934dbd0
  modified: 2026-10-29T11:07:21.082Z
---

event-shop.jp（社内イベント百貨店）の問合せ返信を下書きするときは、`tools/event-shop-reply-context.mjs collect` で材料を集め、`check` で下書きの金額を照合してから seisaku-team@ に入れる。

**Why:** 2026-10-27 スリーエー様の下書きで、公開料金ページの「ゲームスライド 11,000円〜」（汎用商品 game-slide）をクイズイントロドン（quiz-intro-don・110,000円）の価格として書いた。さらに 管理者 が 10/26 に Bot↔森さん DM へ出していた返信案（格付け 250,000／予選 180,000／送料 22,000）を読まずに作った。nishi が 10/29 に下書きを見て「イントロドンが1万円からはおかしい」と指摘（送信版は正しかったが、誤った下書きが残っていた）。

**How to apply:** 金額の優先は 社内返信案（管理者・担当者の DM／#案件問い合わせ）＞ Supabase products の price_min。カテゴリ要約の「〜円〜」は使わない。check が NG なら下書きに入れない。送信後は同スレッドの古い下書きを delete-draft で消す。手順は skill case-consult-sources に追記。関連 [[project-3a-consulting-kakuzuke-inquiry]] [[feedback-read-bot-dm-channel-before-asking-forward]]
