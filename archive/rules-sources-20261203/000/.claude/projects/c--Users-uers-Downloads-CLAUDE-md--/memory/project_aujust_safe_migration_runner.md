---
name: project_aujust_safe_migration_runner
description: aujust の本番 migration は scripts/apply-migration.mjs 経由で Claude が適用できる（allow 済み・要 NODE_EXTRA_CA_CERTS）。Supabase の private CA と event trigger allowlist が前提
metadata:
  node_type: memory
  type: project
  originSessionId: 336d32bd-92da-43b9-9906-8b690db7772c
  modified: 2026-10-08T09:01:19.227Z
---

**aujust 営業アプリの本番 DB への migration 適用は Claude が完結できる**（2026-10-08 確立）。
kim の操作は不要（許可は 2026-10-04 に1回入れて恒久化済み）。

```
cd "C:/Users/uers/Downloads/CLAUDE.md配布/aujust-sales-automation"
NODE_EXTRA_CA_CERTS=<supabase-root.pem> node scripts/apply-migration.mjs --file <名前>.sql --apply
```

- **`NODE_EXTRA_CA_CERTS` が必須**。Supabase は private CA（`Supabase Root 2021 CA`）なので、
  付けないと `SELF_SIGNED_CERT_IN_CHAIN` で落ちる。公式配布 URL `supabase.com/downloads/prod-ca-2021.crt`
  は **404**。取得は `openssl s_client -starttls postgres -connect db.<ref>.supabase.co:5432 -showcerts`
  からルート証明書を切り出す。
- このランナーは **allowlist 文法**（add column / create index / comment on 等）しか実行できず、
  `drop`/`delete`/`update` を含む SQL はバッチごと exit 2 で拒否する。設計上データ移行用途には使えない。
- 本番 DB には Supabase 標準の event trigger が6件ある（`pgrst_ddl_watch` `pgrst_drop_watch`
  `issue_graphql_placeholder` `issue_pg_graphql_access` `issue_pg_cron_access` `issue_pg_net_access`）。
  allowlist 済み。**未知の名前が増えたら拒否される**（その時は名前が表示される）。
- `--list` の「未適用」は**履歴テーブル基準**。オブジェクトの実在を意味しないので、
  これだけで「本番にカラムが無い」と断定しない（2026-10-04 にこれで誤報を出した）。
- `--apply` は「適用成功」と「既に適用済み」を区別し、**期待カラムの実在を確認できないと成功と言わない**
  （PR #131 で固定。沈黙 failure の再発防止）。

**Why:** 以前は本番 DDL が classifier の `Production Deploy` で止まり、毎回 kim が Supabase の
SQL Editor に貼っていた。「広い許可」ではなく「破壊的 SQL を構造的に実行できないスクリプト1本だけを許可」
という形にしたことで、安全性を落とさずに kim の手作業をゼロにできた。

関連: [[feedback_settings_allow_via_converge_not_manual_edit]] [[feedback-codex-report-green-but-windows-fails]]
