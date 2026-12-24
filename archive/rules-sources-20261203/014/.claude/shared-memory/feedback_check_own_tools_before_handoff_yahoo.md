---
name: feedback-check-own-tools-before-handoff-yahoo
description: ヤフオク入札・Yahoo購入状況は自作スナイパーとYahooログイン済みプロファイルで扱える。kimに手入札を頼む/購入有無を聞く前に必ず使う
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3c1737ab-99f4-4e4e-85b0-8d588c300928
  modified: 2026-10-12T06:14:39.224Z
---

ヤフオクの入札は自作スナイパー（[[project-yahoo-auction-sniper]]、`node add.mjs --url <URL> --max <上限>`）で Claude が登録できる。Yahoo!ショッピング/ヤフオクの注文・落札状況は Yahoo!メール（kimkon1011@yahoo.co.jp）に届くので `yahoo-mail-search.mjs --query "<店名や商品名>"` で確認できる（[[reference-yahoo-login-session]]）。

**Why:** 2026-10-01〜10-12 の東邦中古PC購入で、memory を引かずに kim に「上限5,000円で手入札して」と手渡しし、2回競り負け（落札9,000円/10,001円）。さらに kim@orgiast.jp の Gmail だけ見て「2台目は未注文」と判断し、10/9 に注文済みの PC を再注文させかけた（Yahoo の通知は個人 Yahoo!メール宛）。kim に「自動入札、以前作ったけど使えないの？」と指摘された。

**How to apply:**
- ヤフオク入札が絡む依頼 → 手入札を頼まず、スナイパー登録（上限額は落札相場から。金額コミットなので登録前に上限だけ kim に確認）。
- 「買ったか」の判定 → Gmail(kim@orgiast.jp) に加え Yahoo!メールも必ず検索。ラクマ・メルカリは Gmail 側。片方だけで「未購入」と書かない。
- 実行前に jobs.json の pending の発火時刻を確認し、発火数分前はプロファイルを開かない（ロック競合）。
