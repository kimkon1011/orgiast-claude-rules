---
name: project-aujust-gmail-ingestion-pgcron
description: aujust 営業アプリの Gmail 取り込みは 2026-10-17 から Supabase pg_cron（10分ごと）起動。GitHub Actions の schedule は間引きで使えない。開発系通知は取り込まない
metadata:
  node_type: memory
  type: project
  originSessionId: 8e164339-e871-464f-9b02-eb629e071144
  modified: 2026-10-17T03:51:50.011Z
---

aujust-sales-automation の Gmail 取り込み（/api/cron/gmail-poll）の現状（2026-10-17 本番実測）:
- 起動は Supabase pg_cron ジョブ `aujust-gmail-poll`（*/10、migration 0078、鍵は Vault `aujust_cron_secret`＝.env.local の CRON_SECRET）。cron-polling.yml からは外した（二重起動は顧客・案件作成で競合しうる）。確認は cron.job_run_details と net._http_response。
- 対象は env GMAIL_POLL_USERS = kim@,seisaku-team@。時間はアカウント均等配分＋開始順ローテーション（app_settings gmail_poll_rotation）＋新着優先。アカウント別結果は app_settings `gmail_poll_account::<label>`。
- GitHub/Vercel 等の開発系機械通知は検索で除外し、紐付けもしない（src/lib/system-notification.ts）。Precedence/Auto-Submitted の自動配信は従来どおり紐付けして表示だけ抑止。
- `vercel env pull` は Sensitive 変数（CRON_SECRET 等）を空文字で返す。鍵は .env.local から取り、本番 API に当てて 200 を確かめてから使う。

**Why:** 10/17 時点で seisaku-team@ の取り込みが7日0件、kim@ も約6日遅れだった。真因は (1) 共有 deadline＋固定順で2番目が毎回0件 (2) GitHub schedule が27時間で8回に間引かれ処理量不足。PR #155〜#158。
**How to apply:** 取り込み遅れの調査は app_settings と integration_sync_state.last_success_at、pg_cron 実行記録から見る。Gmail 側でフィルタ・アーカイブしても取り込みには影響しない（受信箱非依存）。関連: [[feedback-fix-side-effects-dont-just-report]]
