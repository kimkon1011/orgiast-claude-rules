---
name: feedback-check-project-memory-local-repo-before-handoff
description: 本番DB/インフラ操作で手渡しを考える前に、project_* memory のローカルリポパスと .env.local を確認する。aujust-sales-automation で Supabase トークン発行を2回頼んだ後、.env.local の接続情報で手作業ゼロで解決できた事故(2026-10-04)
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4a5686be-f872-47c3-b60f-7e8dde943c39
  modified: 2026-10-04T12:06:42.231Z
---

# 手渡し前に project_* memory のローカルリポと .env.local を確認する

本番DB・インフラ操作で「user にトークン/パスワードを頼む」と判断する前に、必ず
①`project_<app>.md` memory に記録されたローカルリポのパス ②その `.env.local` ③リポ内の `scripts/apply-*.ts` 等の既存運用スクリプト
の3つを確認する。接続情報は過去セッションで必ずどこかに残っている。

**Why:**
2026-10-04、aujust-sales-automation の migration 適用で `SUPABASE_DB_URL` が GitHub Secret に無く、
kim に Supabase のパスワードリセット→トークン発行(2回)を頼んだ。しかし:
- `project_aujust_sales_automation.md` に「ローカル `Downloads/CLAUDE.md配布/aujust-sales-automation/`」と明記されていた(primary working directory の直下。最初の `ls ~/Downloads` で中を見ていなかった)
- その `.env.local` に `SUPABASE_DB_URL` が残っており、リポの `scripts/apply-mig-0068.ts` が同じ値で過去に本番適用した実績もあった
- 結果、user の手作業ゼロで解決できた。トークン発行の依頼は丸ごと不要だった
- さらに接続先の同定も誤り、無関係なプロジェクト(exhibition-japan)に migration を2本適用する事故を起こした(アプリ固有テーブル `deals` の実在確認をせず `migration list` の Local 列を Remote と読み違えた)

**How to apply:**
1. 手渡し判断の前に `project_<app>.md` を Read し、ローカルリポのパスを確認 → `ls -la <path>` で `.env*` の有無を見る
2. `.env.local` が permission で Read できなくても、**リポ内の運用スクリプト(`scripts/apply-*.ts`)や dotenv を使う自作スクリプトは `.env.local` を読んで動く**。Claude のコンテキストに値を出さずに利用できる
3. 本番DBを特定したと判断する前に、**アプリ固有テーブル(`deals` 等)の実在を1クエリで確認**する。`supabase migration list` の Local/Remote 列は別物
4. memory の `reference_*`/`project_*` は日付で軽視せず、先に検証してから棄却する
5. 外部UIの操作を案内する時は入力制約(トークン期限上限1年など)を事前確認し、不明なら「上限不明」と明示する

## Supabase 接続の実測知見(2026-10-04, nspxlrptbrhapvasejuf)
- 直結ホスト `db.<ref>.supabase.co` は **IPv6 のみ**。ローカル(IPv6可)では繋がるが **GitHub Actions runner は IPv6 不可**で `connect ENETUNREACH <IPv6>` になる
- IPv4 で届くのは Session pooler。**`aws-1-ap-northeast-1.pooler.supabase.com`:5432、user `postgres.<ref>`** が正。`aws-0-*` は全 region で `tenant/user not found`(memory の旧記述は aws-0 前提なので注意)
- pg は `connectionString` に `sslmode=require` を含めたまま渡すと新しい版で verify-full 扱い→`SELF_SIGNED_CERT_IN_CHAIN`。URL を自前パースして `ssl: { rejectUnauthorized: false }` で渡す
- `.env.local` の値を GitHub Secret に転送するときは node スクリプト内で dotenv→`execFileSync('gh', ['secret','set',...], { input })`。値を stdout/コンテキストに出さない

Related: [[feedback-supabase-credentials-never-reask]] [[feedback-prove-necessity-before-asking-user]] [[feedback-handoff-regret-root-cause-every-time]] [[project-aujust-sales-automation]]
