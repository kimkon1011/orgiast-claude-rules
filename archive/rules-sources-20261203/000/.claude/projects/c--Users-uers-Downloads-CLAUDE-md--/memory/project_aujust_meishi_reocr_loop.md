---
name: project-aujust-meishi-reocr-loop
description: aujust の名刺フォーム同期が同じ27件を15分ごとにOCRし直していた欠陥。PR #76+#81 で解決・本番反映・実測検証済み。残るのはDrive画像404で復旧不能な13件
metadata:
  node_type: memory
  type: project
---

`aujust-sales-automation` の `cron-polling`（15分毎・約2,400分/月＝Actions 費用の最大項目）が
111秒かかっていた真因は `名刺 form sync (増分)` の **68秒**。処理量ではなく**再処理ループの欠陥**だった。
**2026-08-26 に解決・本番反映・実測検証済み**（PR #76 → PR #81）。

## 何が起きていたか
`customers.meishi_form_response_id` には `0029_meishi_exhibition.sql` の**部分 UNIQUE index** があり、
「取込済み集合」をこの**単一カラム**から作っていたため、複数のフォーム回答が `findExistingCustomer` で
同一顧客に dedup されると**記録できるのは最後の1件だけ**。さらに既存更新パスが無条件で
`meishi_form_response_id: rid` を上書きし `update` のエラーも見ていなかったため、
2件が同一顧客に当たると**互いを追い出し合うフリップフロップ**になっていた。
→ 根本原因の型は [[feedback-processed-set-needs-own-key-space]]。

## 直した内容
- **PR #76**（base=`cost-opt-haiku`）: 消化済み `response_id` を専用台帳 `meishi_form_ingested`
  （主キー=`response_id`・migration `0064`）で持つ。既存259件をバックフィル。
  既存顧客の `meishi_form_response_id` は**空欄時のみ**設定。`update` のエラーを `errors` に出す。
  OCR の一時失敗は `attempts` で**3回打ち切り**（§2.8.2）。
- **PR #81**（base=`cost-opt-haiku` / 本セッション）: 台帳に残った2件の欠陥。
  ① 終局 outcome の upsert が `ignoreDuplicates: true` で既存 `ocr_failed` 行を上書きできず、
  OCR が成功に転じても `attempts` が3に達するまで再処理が続いていた（1回答あたり最大2回の無駄な OCR）。
  ② `recordOcrFailure` が `customer_id` を書かず、打ち切った名刺の追跡ができなかった。
  migration `0065` で台帳を追い足し（**320行=フォーム回答数と一致。台帳が正本になった**）。

## 実測（本番・推測ではない）
| | 修正前 | 修正後 |
|---|---|---|
| `名刺 form sync` ステップ | 68〜80秒 | **4秒** |
| `cron-polling` ジョブ | 111〜148秒（2分課金） | **48〜58秒（1分課金）** |
| `updatedExisting` | 毎回 27（同一値が8連続） | **0** |

削減: 約-1,200分/月（約$9.6/月）＋ 空振りの Vision OCR 約24,000回/月・Drive API 約73,000回/月。
滞留していた61件の内訳は `excluded_sender` 19 / `excluded_venue` 15 / `ocr_failed` 13 / `updated` 2 / 旧カラムずれ12。

## 残っていること
- **`ocr_failed` で打ち切った13件は Drive の画像が全て 404（削除済み）**。画像は復旧不能で打ち切りは正しい挙動。
  本文テキストからの顧客登録は済んでいるので顧客データの欠損ではない。台帳に `customer_id` が入るので
  「どの顧客の名刺画像が失われたか」は追跡できる。
- 本番ブランチは `cost-opt-haiku` のまま（(B) を採用）→ [[feedback-aujust-vercel-main-clobbers-prod]]。
  `main` の `meishi-sync.ts` はこの修正を含まない古い実装のままで、両ブランチの収束は未決。

関連: [[feedback-gha-billing-block-kills-private-cron]] [[project-aujust-sales-automation]]

## 索引の要約
- PR #76/#81 で台帳化。68秒→4秒・updatedExisting 27→0・1分課金化。残=Drive画像404の13件
