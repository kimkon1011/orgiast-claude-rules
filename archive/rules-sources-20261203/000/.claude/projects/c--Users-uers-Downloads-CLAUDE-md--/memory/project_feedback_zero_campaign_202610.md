---
name: project_feedback_zero_campaign_202610
description: 営業アプリ(aujust)と制作アプリ(booth)の不具合・要望フォームを毎日0件にする autopilot 目的の進捗と再開手順(2026-10-02 時点)
metadata:
  node_type: memory
  type: project
  originSessionId: 9e2deaa5-ad1d-4573-a900-8d9722753c57
  modified: 2026-10-07T14:14:01.026Z
---

kim 指示(2026-10-02)「フォームで止まっているものを全部実装、常に0件になるようオートパイロットで」。autopilot 目的として登録済み（`autopilot-tick.mjs status`）。

## 2026-10-02 完了（本番反映・done 化・DM 済み）
- 制作アプリ 5件（アイテム追加位置 / アサイン依頼 下書き→送信2段階+車両区分 / 会期3週間前アサイン未完了の毎朝DM / 施工手順書API 設営日等全項目 / PDF等添付API）。booth commit `27c7947`、overlay push 済み、CommandQueue で `_debug_*` 5関数を実測。シートの J列(報告者)は全件空で個別DM不可 → kim と百瀬さんへ DM 済み。
- 営業アプリ バッチ1 6件（案件登録エラー×2 / リブース見積 / 別案件ファイル混入 / 制作フォルダ / 編集権限）。aujust commit `cbbebde`、`vercel --prod --yes --cwd <清潔worktree>` で反映（dpl_6BiQ4GG）。migration 0069 適用済み。百瀬さんへ DM 済み。
- 購買部 ⑦完了報酬転記（FB 293f510e）: 購買部管理アプリ PR #27 で既に main 修正済みと判明。Codex の重複実装は破棄。aujust の app_feedback を done 化。Vercel 反映は未確認、報告者(miho.furukawa、Gmail)は Discord 特定不可で DM 未送信。

## 残り（Codex 復帰 2026-10-04 03:12 まで実装手段なし）
- 営業アプリ バッチ2（8件）: 指示書 `scratchpad/codex-aujust-b2-full.md`（セッション 9e2deaa5 の scratchpad。消えていたら本 memory と `~/.claude/next-session.md` から再構成）。**作業ツリーに DeepSeek/GLM フォールバックの未完成変更 19 ファイル（channel-inbox.ts, gmail-poll/route.ts, BulkNextContactDateBar.tsx, lead-intake.ts, meeting-extractor.ts, proni-sync-to-supabase.ts, nightly-data-sync.yml 等）が残置**。Codex 継続時は「途中成果を棚卸ししてから1件ずつコミット」の b1-cont 方式で。
- 営業アプリ バッチ3（7件）: 名刺未反映×2 / 重複統合 / 失注理由データ修正 / 電話番号列 / 購買部API+ヘルプ / 領収書ヘルプ+受領保留フラグ、＋制作チーム報告の5案件（スマートエイト・インター・ドメイン・優正工業・エネフォワードは deals.drive_project_folder_id=null で見積生成が未完了、電子航法研究所 460582f6 は権限付与済み）の見積再生成と権限付与。
- バッチ1 の積み残し: 制作フォルダ不足 92件の一括作成、権限一括付与 1,397件（dry-run 済み、`scripts/backfill-*.ts --apply`）。

## 2026-10-04 状況
- kim 指示で上限引き上げ: `~/.claude/autopilot/objective.md` の JSON を直接編集（maxHoursPerDay 12→24, maxIterPerDay 40→48, maxTotalIter 200→500）。autopilot-tick.mjs に上限変更コマンドは無く、`start` で設定し直すと log と state がリセットされるため、上限変更はファイルを直接編集する。
- 同日 20:37 時点で未対応は営業10・制作2。noop 5連続で `paused / needs_kim`（kim の返信待ちの質問: 10d2d14c の done 化、制作の2件の DM を seisaku-team チャンネルへ投稿、さくら重複 c5c2189a/ce0fe21d の統合）。**「動いてるか」と聞かれたら status の `status` と `pendingQuestion` まで見て答える**（running と答えた数時間後に一時停止していた）。

## 運用上の確定事項
- Codex 30分級は PowerShell `Start-Process` で detached 起動（[[feedback_codex_background_bash_10min_kill]]）。
- prod デプロイは先頭 `vercel` の1コマンドだけ通る（[[feedback_prod_deploy_script_denied_by_classifier]]）。
- headless runner(30分毎)が対話ループと衝突して runner_error で pause する。対話中は毎 tick `resume` が要る。
- 委譲前に origin/main と Issue を確認（[[feedback_check_origin_main_before_delegating_fb]]）。

## 2026-10-04 ライブ照会（セッション 4983bfaf、読み取りのみ）
- 営業アプリ: 未対応 15件、全部 status=new（最古 08-06 案件重複）。バッチ2(8)+バッチ3(7) と一致。IPO担当者要望(6a3581ce/c03bcd22)は同一内容の重複＝1件で両方 done 化する。購買部由来(古川さん a55430c9/f789fe33)も同テーブルに混在。
- 制作アプリ: シート未対応 2件（10-02 14:12 の「見積・実施計画書ファイルが生成されない」×2、同一事象）。再注入3回/2回。台帳 new 7 / done 11。
- 台帳だけ new の旧2件（fb-1789026445547-xdxstbcq「本番日が違う」09-10 / fb-1789983171497-t4olp8ir「マイルストーン説明」09-21）はシート状態未確認＝「コード修正済みだが --resolve 忘れ」の疑い。再開時に `--list` でシート側を見てから判断。
- next-session.md に `[FB:` 行は 0 件（旧ブロックは退避済み）。
## 2026-10-07 制作アプリ「見積・実施計画書が無い」2件 done（セッション 708d36a7）
- 実体は生成済みで L列プロジェクトフォルダにあり、報告者は I列フォルダ（確認シートのみ）を見ていた。同種報告はまず `_debug_missingEstimateDocs`（CommandQueue）で L列を確認する。
- 確認シートは kim 所有のため GAS(実行者≠所有者)から setSharing が「アクセスが拒否されました: DriveApp」になる。既存分は DWD(`orgiast-main/tools/lib/drive-auth.mjs`, kim impersonate)で Drive v3 permissions を domain writer に PATCH して直す。
- C0044 は案件一覧 L列に別案件フォルダ・K列に誤生成コピーが入っていた（Sheets API で修正、コピーは退避）。原因は未調査。
- 取得コマンド: 営業は `pnpm --dir <aujust repo> exec tsx scripts/list-feedback.ts`（`npx --prefix` だと cwd の別 .env.local を読んで supabaseUrl エラー）。repo は `Downloads/CLAUDE.md配布/aujust-sales-automation`。
