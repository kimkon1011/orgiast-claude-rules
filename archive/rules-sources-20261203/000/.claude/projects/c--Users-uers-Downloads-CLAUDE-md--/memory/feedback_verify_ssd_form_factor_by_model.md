---
name: feedback-verify-ssd-form-factor-by-model
description: "中古SSD/HDDを推奨する前に型番でフォームファクタとコネクタ(2.5\"SATA/1.8\"LIF/ZIF/mSATA/M.2)を検索確認する"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 93ead0f9-e281-4174-b1e8-416aed6c3a67
  modified: 2026-11-24T03:56:01.543Z
---

中古ストレージを推奨するときは、出品タイトルの「SATA」「SSD」だけで判断せず、型番で仕様を検索してフォームファクタとコネクタ形状を確認してから推奨する。

**Why:** 2026-11 GIGABYTE機修理で「東芝 SSD 128GB THNSNC128GMLJ SATA」(PayPayフリマ1,550円)を2.5インチSATAとして推奨したが、実物は1.8インチLIF(24pin)の基板だけで、通常のSATAケーブルに挿さらず変換アダプタ購入が追加で必要になった。

**How to apply:** used-shopping の候補表に「型番→形状(検索出典)」列を必ず入れる。THNSNC…GMLJ/GMDJ 等の Toshiba HG3 末尾 M* は LIF/blade 系を疑う。確認できなければ「形状未確認」と書き推奨しない。[[used-shopping]]
