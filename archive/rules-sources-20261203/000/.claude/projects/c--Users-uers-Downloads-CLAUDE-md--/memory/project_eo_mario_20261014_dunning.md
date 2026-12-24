---
name: project-eo-mario-20261014-dunning
description: "EOマリオ懇親会(2026-10-14)立替精算 請求書6件(EO261014-01〜06, 各7,072円)の11/1入金確認・催促下書きをタスクスケジューラに予約済み"
metadata:
  node_type: memory
  type: project
  originSessionId: 02ef959d-cc34-40e9-8b68-f9daf655b249
  modified: 2026-10-15T09:25:41.948Z
---

2026-10-14 EOマリオフォーラム懇親会 49,500円(kim個人PayPay払い)を7名割り。請求書6件(Drive フォルダ 1-4TRoTU85nAI_7nGdnhAhCbZso8Ay0XW)、freee 収入取引 3841022940〜3841022966(立替金・期日10/31)、支出 3841022933(立替金42,432+交際費7,068/役員借入金決済)。

2026-11-01 09:00 にタスク `Orgiast-EO-Dunning-20261101` が `C:\Users\uers\.claude\scheduled\eo-dunning-20261101.mjs` を実行: freee決済状態→PayPay銀行明細の7,072円をカナ照合して入金登録→未入金者へ kim@orgiast.jp の Gmail 下書き(送信しない)→kim に Discord DM。ログは同フォルダ eo-dunning-20261101.log。

**Why:** kim 指示「11/1に入金されたかを追いかけて催促して」(2026-10-15)。外部宛は下書きまで(組織ルール)。
**How to apply:** 11/1 以降は log を読んで結果確認。PayPay個人送金で受け取った分は freee に出ないので kim に確認。関連 [[reference-freee-query-tool]]

## 2026-10-22 疎通確認（dry-run 実測）

- タスクは `Ready` / `NextRunTime 2026-11-01 09:00` / `LogonType Interactive`（=kim がログオン中に実行。PC が落ちていれば `StartWhenAvailable` で復帰後に1回走る）。
- dry-run 2回実施し、freee 取引6件の読取・PayPay銀行2口座の明細照合・Gmail下書き(kim@orgiast.jp, dry-run)・DM本文まで正常。
- **10/22 時点で 6名中4名が入金済み**（飛渡 10/16 / 田中・七種・清水 10/15、いずれも PayPay銀行 7,072円）。11/1 の本番実行でこの4件を freee に入金登録する。未入金は藤城・米倉の2名 → 催促下書き。
- 11/1 は日曜のため、10/31(土)以降の振込は 11/2 反映になり「未入金」扱いで下書きが出る可能性がある（文面は「念のため」なので送信前に kim が判断）。
- 堅牢化: 例外時に DM で失敗通知（従来は無言失敗）、入金登録/下書きは1件失敗でも継続、`notify-kim` は CLI が未達でも exit 0 のため**戻り値 `delivered` を直接見てログに残す**よう変更（実測 `delivered:"dm"`）。
