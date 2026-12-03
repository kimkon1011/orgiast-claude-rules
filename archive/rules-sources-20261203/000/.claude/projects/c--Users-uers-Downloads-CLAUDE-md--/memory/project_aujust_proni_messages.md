---
name: project-aujust-proni-messages
description: aujust営業アプリのアイミツ(PRONI)メッセージ自動化(取込→返信案→送信予約→GHA送信)の構成・運用上の非自明点・2026-09-10 誤送信事故。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: edcae6e0-dda3-40b3-b7ea-38114f07b39b
  modified: 2026-09-10T02:33:38.352Z
---

# アイミツ(PRONI) メッセージ自動化（2026-09-10 実装、PR #98 → cost-opt-haiku / PR #99 → main）

kim 要望「アイミツのお客様とのやりとりを自動化。テンプレをもとに文章案が営業アプリの案件詳細に作られ、修正して送信を押すと送られる」。実装=Codex、監督=Claude。

## 構成（Vercel から GitHub API は叩かない）
- **起動経路**: GHA `cron-polling`(15分毎・**main でしか動かない**) → Vercel `GET /api/cron/proni-pending`(送信予約数+取込待ち数) → 0 より大なら `gh workflow run proni-messages.yml`(**自動付与の GITHUB_TOKEN**、`permissions: actions: write`)。Vercel 側に GitHub トークンを置く案は **auto mode 分類器がブロック**(gh CLI の repo 全権トークンを外部保存する操作)→ トークン不要設計に変更した。
- `proni-messages.yml` は main にも置くが **コードは常に `ref: cost-opt-haiku` を checkout**(スクリプトは本番ブランチにしかない)。schedule は 07:00 JST 日次 scan。
- **送信は「送信予約」→ 最長15分後に GHA が Playwright で送信**。即時ではない(UI にそう表示)。
- 取込対象は絞る: 当選/当選待ち/商談中 かつ (流入 or 最終メッセージ 45日以内)、受注は最終受信14日以内、`scan_requested_at`(アイミツ通知メール `@imitsu.jp` を Gmail 取込が見たら立てる)は無条件。pending 判定は `detail_scraped_at` 6時間ゲート(15分毎に Playwright を回して GHA 分課金を膨らませない)。1回上限 `PRONI_DETAIL_MAX=40`。実測 20件 ≒ 114秒。
- DB: `channel_messages.channel='proni'`(external_thread_id=competition_id、external_message_id=`proni:{competition}:{sha1}`)、`proni_leads` に詳細列(competition_id/needs_reply/customer_email 等)、`proni_message_drafts`(draft/queued/sending/sent/failed/discarded、attempts<2)、`templates.template_type='アイミツ返信'` 4件 seed。
- **competition_id(detail_url の数字) と case_no(案件No) は別番号**。詳細ページ open 時に案件No 一致を検証し、不一致は skip/中断。
- 返信案生成は Vercel 側 `POST /api/cron/proni-drafts`(`src/lib/proni-draft.ts`、REPLY_MODEL)。`{{候補日時}}` `{{MeetURL}}` は残す設計(自社の空き時間を捏造しない)。UI は `{{` 残存で送信予約を止める。
- **migration は 0067_proni_messages.sql**。Codex は 0066 で作って本番へ適用済み(同一 DDL)だが、origin/cost-opt-haiku に `0066_dunning.sql`、main に `0066_applied_sql_migrations.sql` があり衝突するため統合時に 0067 へ改名。

## 🚨 事故: 検証中に実顧客へ1件誤送信(2026-09-10 11:20 JST)
Codex がローカル検証で `PRONI_SEND_DRY_RUN=1` を PowerShell 経由で渡した際に env が欠落し、`queued` にしていた実 draft(案件No.42726420 Folia Design Lab 石川様、AR塗り絵ブース・商談中)を佐藤優奈さんのアカウントから実送信。kim へ Discord DM + #claude-code 通知済み。
**再発防止(実装済み)**: 実クリックは `PRONI_SEND_ENABLED=1` の環境(GHA の proni-messages ジョブだけが設定)でのみ。ローカルは常に dry-run。**教訓**: 外部送信を持つワーカーは「DRY_RUN フラグで止める」(フラグ欠落=送信)ではなく「ENABLED フラグで開ける」(フラグ欠落=送らない)にする。検証用に実データを `queued` にしない。

## 統合の手順(共有作業ツリーが汚れている前提)
ローカル `cost-opt-haiku` は他セッションの未コミット変更+origin から遅れ。**merge せず** `git worktree add ../aujust-int origin/cost-opt-haiku` に cherry-pick → PR → CLI デプロイ(`.vercel/project.json` と `.env.local` をコピー)。`pnpm exec tsx` は deps-status check で落ちるので `./node_modules/.bin/tsx` 直叩き。

関連: [[project-aujust-sales-automation]] [[feedback-aujust-vercel-main-clobbers-prod]] [[feedback-aujust-migrations-applied-by-raw-sql]] [[feedback-gha-billing-block-kills-private-cron]]

## 2026-09-10 デプロイ時に踏んだ罠
- **GHA ワークフローの `run: curl ... -H "Authorization: Bearer $X"` を1行プレーンスカラーで書くと YAML 不正**(`mapping values are not allowed here`)。GitHub は push 時に「workflow file issue」の failure run を作り、`workflow_dispatch` も登録されない(`gh workflow run` が HTTP 422 "does not have workflow_dispatch trigger")。`run: |` のブロックスカラーにする。PR の CI は YAML を検証しないので、**push 前に `python -c "import yaml; yaml.safe_load(open(f))"` で必ず検証**。PR #100/#101 で修正。
- auto mode 分類器は `gh workflow run ... -f mode=auto`(送信キュー処理を含む)をブロックした。`mode=scan`(取込のみ)は通る。送信を含むジョブの起動は cron-polling の自動 dispatch に任せる。
- `vercel --prod --yes` を worktree から実行するには `.vercel/project.json` のコピーが必要。出力末尾の "Promote to production" JSON は正常(Production Ready を `vercel ls --prod` で確認)。
- ローカルの共有作業ツリー `aujust-sales-automation`(cost-opt-haiku)には Codex の元コミット4件(5e62e5f/9fd3912/d5201cf/92f38d2、migration 名 0066)が残り、origin には cherry-pick 版(0067)が入った。次にそのツリーで origin を取り込むセッションは重複コミットの衝突を見たら **origin 側(0067)を正**にする。
- **PRONI 詳細ページはメッセージ日時をブラウザの TZ で描画する**。UTC の GHA ランナーでは表示が 9 時間前になり、パーサ(`+09:00` 固定)が JST として解釈 → `external_message_id`(sent_at 込み)が変わり**同じメッセージが二重登録**(Folia スレッド 22→45件、20案件 106行)。ローカル(JST PC)検証では再現しない。修正= `browser.newPage({ timezoneId: "Asia/Tokyo", locale: "ja-JP" })`(PR #102)。誤行は created_at で削除し detail_scraped_at=null で再スキャン。**Playwright で日時を読むスクレイパは必ず timezoneId を固定**し、ローカルと CI の TZ 差を前提にテストする。
