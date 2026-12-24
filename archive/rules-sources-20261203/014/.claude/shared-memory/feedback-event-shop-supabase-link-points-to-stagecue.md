---
count: 2
name: feedback-event-shop-supabase-link-points-to-stagecue
description: event-shop フォルダの supabase CLI link は StageCue(ctpaexnfzbxdmtmolbae)。--linked で流すと別DBに入る。event-shop本番DB(nspxlrptbrhapvasejuf)は seisaku-team@ でのSQLエディタ経由
metadata:
  node_type: memory
  type: feedback
  originSessionId: 91cd4fa3-b4f7-4d3f-8e74-3aafc70305cc
  modified: 2026-11-02T11:48:15.262Z
---

[path] の `supabase/.temp/project-ref` は **stagecue (ctpaexnfzbxdmtmolbae)** を指している。`supabase db query --linked` や `migration list --linked` は event-shop ではなく StageCue の DB を触る。2026-10-07 の migration 0007 はこれで StageCue に入っていた（2026-10-09 に drop + `migration repair --status reverted 0007` で戻した）。

event-shop 本番 DB は `.env.local` の SUPABASE_URL の ref = **nspxlrptbrhapvasejuf**（seisaku-team-org's Org / aujust-sales-automation と共有、PRODUCTION）。この PC の CLI ログインと nishi のブラウザ既定ログイン(組織 nishi-orgiast)からは見えない。DB パスワードもこの PC に無い。

**Why:** link 先を確かめず `--linked` で適用し、「適用済み」と誤認した。
**How to apply:**
- event-shop で `--linked` を使う前に、project-ref と SUPABASE_URL の ref が一致するかを見る。
- event-shop 本番への DDL は、nishi にシークレットウィンドウで seisaku-team@orgiast.jp ログイン→ `https://supabase.com/dashboard/project/nspxlrptbrhapvasejuf/sql/new` に貼って Run を頼むのが通った経路（2026-10-12 成功）。`supabase db push` は使わない（[[feedback_aujust_migrations_applied_by_raw_sql]]）。
- 適用確認は service_role で `/rest/v1/<table>?select=id&limit=1` を叩き 200/404 を見る。

**2026-10-19 追記（発行手順の正本）:** 発行手順は `[path]`。ショートカット `[path]`（Chrome シークレットでトークン画面→保存スクリプト）。scoped PAT は `sbp_fc` で始まり、有効期限は最長1年、権限は **Database → Read and write**、対象は nspxlrptbrhapvasejuf のみ（**発行画面には ID ではなく名前で出る: Organization「seisaku-team-org's Org」→ Project「aujust-sales-automation」を選ぶ。keiri-hub は別物**。2026-10-28 ID だけ書いた手順で nishi が「どれかわからない」と止まった）。2026-10-19 時点でトークンは未保存（`--dry-run` は ref 解決OK・token なし、本実行は exit 2）。保存後の検証は `node tools/supabase-sql.mjs --query "select 1" --read-only`。

**2026-10-18 追記:** 誤リンクの `supabase/.temp` を `supabase/.temp-wrong-stagecue/` へ退避した（WHY.txt に経緯）。以後 `supabase migration list --linked` などは `LegacyProjectNotLinkedError` で fail-closed になる。本番 DDL 用に `[path]` を追加（Management API `POST /v1/projects/{ref}/database/query`、`~/.claude/supabase.env` の `SUPABASE_ACCESS_TOKEN` を使用、`--dry-run` で接続先 ref を必ず表示）。トークンは 2026-10-06 GA の scoped PAT（`sbp_`、権限 Database read-write、対象は nspxlrptbrhapvasejuf のみ）を seisaku-team@orgiast.jp で発行する。保存は `tools/store-supabase-token.ps1`（非表示入力・ACL を本人のみに制限）。トークン未発行の間は従来の SQL エディタ経路が残る。

**2026-11-02 追記:** 2026-11-02 20:47 の時点でも未保存（check は exit 1）。セッション 91cd4fa3 内の4時間 cron は止めた。見張りは auto-progress 台帳の open 行（check=`~/.claude/scripts/check-event-shop-supabase-token.mjs`）が引き継いでいる。新しい発行画面で選ぶもの: Resource access は Project で aujust-sales-automation、Permissions は Database 行だけ Read and write。

関連: [[project-event-shop-管理者-dm-reply]] [[project-stagecue]]

## 索引の要約
- 誤リンクは 2026-10-18 に退避し fail-closed。本番DDLは tools/supabase-sql.mjs（scoped PAT を ~/.claude/supabase.env に保存）か seisaku-team@ の SQL エディタ
