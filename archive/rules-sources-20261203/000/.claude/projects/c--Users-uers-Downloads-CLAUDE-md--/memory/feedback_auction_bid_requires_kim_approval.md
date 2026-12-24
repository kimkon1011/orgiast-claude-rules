---
name: feedback_auction_bid_requires_kim_approval
description: ヤフオク等の入札は新規登録・再登録・上限変更・skipped/取消の再開すべて kim 承認制。必要なら kim-inbox に承認待ちで積むだけ
metadata:
  node_type: memory
  type: feedback
  originSessionId: a644b252-2b7c-467c-84f6-b6c53f85e6ca
  modified: 2026-11-18T06:55:18.195Z
---

入札（yahoo-auction-sniper の add.mjs 登録・jobs.json の再開・maxBid 変更・skipped/取消の pending 戻し）は、kim の明示承認なしに行わない（kim 2026-11-18 グロボ経由指示）。
定期確認・代理再開・cron の確認でも、やるのは結果の確認と報告だけ。

**Why:** R640 メモリで、複数セッションが別々に候補を登録した結果、o1251512206 を 81,000円で落札済みなのに、上限 10万円の r1251676016 などがまだ有効になっていた。二重購入の一歩手前だった。o1251512206 の maxBid は 120,000円で、kim が決めた上限 10万円も超えていた。入札は取り消せない社外への約束（組織指示18）にあたる。

**How to apply:** 入札が必要だと判断したら、確認の手前で止める。品名・URL・現在価格・上限・終了日時・理由を `node tools/kim-inbox.mjs --add --kind ask` で承認待ちに積む。落札の確定は jobs.json の result（「不明」がある）を信用せず、商品ページ（「落札おめでとうございます」の表示）か落札分一覧で確かめる。関連: [[feedback_minimize_user_work_absolute]]

**承認記録:** yj-q1251218099（Seagate 2.5インチ 2TB HDD）は kim 承認済み（2026-11-18 16:26 JST、グロボ経由）。上限 5,500円で入札予約を残す・取り消さない・上限は上げない。この承認はこの1件だけ。w-eb-z10000 の自動入札5万円・トレイ購入・o1251512206 の支払いは未承認で保留。
