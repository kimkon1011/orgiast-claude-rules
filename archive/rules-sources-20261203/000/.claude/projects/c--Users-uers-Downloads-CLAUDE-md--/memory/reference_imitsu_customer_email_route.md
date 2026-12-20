---
name: reference-imitsu-customer-email-route
description: アイミツ(PRONI)案件の先方メール・電話・住所・予算は、aujust リポジトリの proni-explore-detail.ts をローカル実行すれば詳細ページから取れる（CI は WAF で login form not found）
metadata:
  node_type: memory
  type: reference
  originSessionId: ef650f97-67d5-4d34-bd5b-fd147cdda779
  modified: 2026-10-22T01:24:11.702Z
---

アイミツ経由の案件で先方メールアドレスが Gmail に無い時の取得経路（2026-10-22 サードウェーブ様で実測成功）。

```
cd C:/Users/uers/Downloads/CLAUDE.md配布/aujust-sales-automation
./node_modules/.bin/tsx scripts/proni-explore-detail.ts <competition_id>
```
- competition_id = アイミツ通知メールの URL `imitsu.jp/mypage/supplier/competitions/<数字>` の数字（案件No とは別番号）。
- 出力 `scripts/.proni-snapshot/detail-<id>.html` を Grep すると「メールアドレス／電話番号／担当者名／会社所在地／予算金額／納期／発注の背景」が読める。閲覧のみで送信はしない。
- 同じ詳細ページに「予算レベル：上限」「コンシェルジュMEMO」もあり、見積前に必ず読む（議事録で単位が曖昧だった予算も明記されていた）。
- GHA の `proni-messages.yml`（mode=scan）は **login form not found** で失敗（2026-10-22）。`proni-sync-to-supabase.ts --rescrape` はローカルでも 0 件だった。当選案件が proni_leads に入っていないことがある。

**Why:** 「メールアドレスが無いので Gmail 下書きにできない」と kim に返しかけた。経路は aujust に既にあった。
**How to apply:** アイミツ案件で先方連絡先・予算条件が要る時は最初にこれを実行する。関連 [[project-aujust-proni-messages]] [[reference-seisaku-team-gmail-draft-route]]
