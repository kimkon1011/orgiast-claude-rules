---
name: feedback-application-form-return-address
description: 申込書を送るときは「ご送信先」を送信元アドレスに書き換える（テンプレの web23@ のままにしない・kim 2026-11-19）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 61008805-96cf-4705-a324-51f3878d8015
  modified: 2026-11-19T01:51:47.997Z
---

見積書テンプレートの「申込」シート B75 には「ご送信先　web23@orgiast.jp　までメールでのご送付をお願い致します」が入っている。申込書を PDF にしてお客様へ送るときは、ここを**そのメールの送信元アドレス**（通常 seisaku-team@orgiast.jp）に書き換えてから書き出す。

**Why:** 261218GRO の申込書が web23@ 宛てのままで、kim に「申込書に記載の返送先を送信する際のアドレスに変更して。ルール化して」と指示された。返送先が送信元と違うと、返ってきた申込書をスレッドで拾えない。
**How to apply:** 申込書を添付する下書きを作る前に 申込!B75 を読み、送信元と違えば書き換える。PDF は range A1:N80・printnotes=false で書き出し、2ページ目のご送信先を目視で確かめる。関連 [[feedback-ipo-bell-tokyo-shipping-included]]

## 索引の要約
- 申込!B75 の web23@ を seisaku-team@ 等に書き換えてから PDF 化（kim 2026-11-19）
