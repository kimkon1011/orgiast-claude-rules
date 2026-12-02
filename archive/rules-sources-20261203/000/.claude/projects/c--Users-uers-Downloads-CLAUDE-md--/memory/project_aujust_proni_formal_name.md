---
name: project-aujust-proni-formal-name
description: aujust営業アプリ PRONI(アイミツ)当選案件の正式名(会社名/担当者/メール/電話)が customers に入らなかった3原因と対策(2026-09-10)。PRONI 同期を触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 55818623-efd8-432a-9663-82b725e4397e
  modified: 2026-09-10T04:00:35.462Z
---

# PRONI 当選案件の「正式名」が入らない問題（kim 2026-09-10 指摘）

## 3つの原因
1. **PRONI の画面変更(2026-09-08頃)で日次同期が凍結**: ログイン後タブURLへ遷移すると条件次第で `/mypage/supplier/high-priority-matchings`(「こちらの案件の進捗はいかがでしょうか？」)へリダイレクトされる。旧 `proni-scrape-all.ts` は URL を検証せず、同じ3枚のカードを7タブ分拾い、case_no 重複で upsert が `ON CONFLICT DO UPDATE command cannot affect row a second time` → 0件更新。DB は 2026-09-07 23:43 JST で止まっていた(09-08 は20分 timeout)。ローカル(JST PC)では再現しない。
2. **「当選待ち」カードは都道府県のみで会社名が無い**。当選待ちも自動昇格対象なので customer が「東京都」等の名前で作られ(8件)、当選後も `[proni:caseNo]` 既存扱いで名前は更新されない。
3. **詳細ページの正式名は `proni_leads.customer_company` 等に書くだけ**で `customers.company_name/contact_name` は更新されず(空欄埋めのみ)、詳細スキャン対象も「45日以内」限定で 159件中139件が未スキャン。

## 対策(実装=Codex、cost-opt-haiku と main の両方へ)
- scrape: タブ URL 検証 + 再 goto、失敗タブは `scrape-meta.json` に記録。sync: case_no 重複除去、失敗タブで exitCode=1。
- `planProniIdentityPatch` / `refreshProniCustomerIdentity`(src/lib/proni-promote.ts): **自動生成し得た名前(都道府県・PRONI No.・カード由来・連結)だけ**正式名で上書き、手直しされた名前は触らない。sync 後・詳細スキャン後に呼ぶ。
- 未スキャンの当選/商談中/受注は年齢不問で一度スキャン(当選待ちは詳細に案件情報が無く `案件No不一致` で失敗するので除外)。失敗は `detail_scan_error/detail_scan_failed_at`(migration **0068**、0067 は proni_messages で使用済み)。
- PRONI 一覧の「クリックしてダウンロード(200件まで)」`/api/mypage/supplier/matchings/csv/<tab>` は **実体が xls(BIFF)**。将来のより堅い取込源候補(未検証)。

**How to apply:** PRONI 由来の customer 名を直すときは `scripts/proni-refresh-identity.ts`(dry-run→`--apply`)。カード由来の名前を「正」と思わない。当選待ちの customer 名は placeholder(`PRONI No.x`)が正常。

関連: [[project-aujust-proni-messages]] [[feedback_aujust_vercel_main_clobbers_prod]] [[feedback_aujust_migrations_applied_by_raw_sql]]
