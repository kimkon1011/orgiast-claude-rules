---
name: project_gigafile_fetch_pipeline
description: "案件受領データ自動取込（メール添付/LINE/ギガファイル→制作フォルダ自動振り分け）。PR #142/#143 実装済み・本番反映は Vercel 再ログイン待ち（2026-10-12）"
metadata:
  node_type: memory
  type: project
  originSessionId: c337ec64-f744-4467-af72-4a7daa8d160b
  modified: 2026-10-15T14:18:00.143Z
---

2026-10-12 kim 依頼「LINE・メールのデータを全部各案件の制作フォルダへ自動アップ、入れるフォルダも選んで（定義はマニュアル p2248）」。本番反映は kim 明示許可済み（migration・secret・マージ）。旧 PR #92 は #143 で置換（未クローズ）。

構成: GAS（案件とフォルダを知る）が `POST /api/external/booth-intake-jobs` にジョブを積む → GH Actions `case-intake.yml`（main 上・checkout ref=cost-opt-haiku・30分毎）の `scripts/case-intake-runner.mjs` が取得→`case-folder-routing.ts` で振り分け→Drive DWD(seisaku-team@) へストリーミング resumable upload。kind=gigafile|mail|line。LINE は `line_group_links`（グループ名→顧客の一意一致で auto）。

- PR #142 `feat/case-intake` → base `cost-opt-haiku`（241 tests pass、head 01cc5ea）
- PR #143 `ci/case-intake-workflow` → base `main`（workflow + migration 0075/0076。**main マージで db-migrate.yml が本番適用**＝DDL を手で流さない正規経路。head c04d469 の次コミットで migration 追加済み）
- GAS: `C:\Users\uers\Downloads\ブース制作アプリ` の worktree（scratchpad/wt-gas）`feat/case-intake-runner` 8378b63（未 push・未 clasp push）。`INTAKE_MODE` 既定 legacy、本番確認後に runner へ。
- 実装は Codex クールダウン（〜10/14 14:14）のため Sonnet サブエージェント。開発主体は cr-PC へ移管中 → 本番後に fleet-mail で変更内容を連絡すること。

**【2026-10-15 更新】サーバ側は本番稼働**: 本番は main 系と判明 → main 向け PR #150 に作り直してマージ（a3d5404）→ db-migrate で 0075/0076 適用 → `vercel --prod`。runner は専用 secret `BOOTH_INTAKE_RUNNER_TOKEN`（GitHub/Vercel 両方。値はどこにも保存していない）、`ANTHROPIC_MODEL=claude-haiku-5-5`。#151 で dry-run に `dry_run_client` 追加。W2 dry-run 成功（C0034 / clientName `W2株式会社` / root `1vGr-PISu25-3U_f4ym9n_hlvZdYdhaju` → メール9件・既存 00預かり素材 解決）。
**残り = GAS**: booth-production-app PR #21（rebase 済み）。本番 GAS が master より約45コミット古いので kim-PC から clasp push しない。cr-PC へ Discord #claude-code（msg 1559962357604548731）で依頼済み（fleet-mail は read-back mismatch）。cr-PC の返信後に INTAKE_MODE=runner の実データ read-back をする。#142/#143/#92 はクローズ未。

**【2026-10-15 E2E 実測】** booth-production-app PR #21 は 10/14 マージ・本番 GAS に CaseIntake.js あり（clasp pull 確認）。ただし INTAKE_MODE=runner と CaseIntake_setupTrigger は未実施らしく peek は5回連続 pending=0。kim-PC からはコマンドキュー `{"command":"CaseIntake_syncCase","args":["C0034"]}`（`H:\マイドライブ\ブース制作アプリ\claude-booth-cmds\cmd_*.json`）で案件単位に積める（INTAKE_MODE 不問）→ queued 9 → workflow_dispatch で runner 実行 → 取得9/保存0/重複スキップ9/失敗0（旧 GAS が 9/15 に `メール添付_` 接頭辞で 00預かり素材 へ保存済みの5ファイルと一致）。`Admin_setIntakeProperty` の allowlist に INTAKE_MODE が無く setupTrigger もコマンド未登録 → cr-PC に fleet-mail mail-1792073417857-6f367485 で依頼済み。Discord Bot は #claude-code に 403 Missing Access（10/15）。#142/#143/#92 クローズ済み。

**（以下は 10/12 時点の古い情報）止まっている点**: Vercel CLI トークン失効（`vercel whoami` = token not valid、auth.json で API 403、keyserve に無し、deploy workflow 無し）。デスクトップに `Vercelに再ログイン（kimkon1011・GitHubで続行）.cmd` を置き、kim に Discord DM 済み。

**再開手順**: vercel whoami 成功を確認 → 本番の現デプロイ元を `vercel inspect` で確認（main 系機能を消さないか）→ #142 マージ → `git worktree add --detach <tmp> origin/cost-opt-haiku` + `.vercel` コピー → `vercel --prod --yes` → GH secret `BOOTH_CONTEXT_TOKEN` 登録（Vercel 側と同値）→ #143 マージ（db-migrate 成功を確認）→ workflow_dispatch dry_run_case で W2(C0034) dry-run → GAS clasp push → INTAKE_MODE=runner → 実データ read-back。

関連: [[feedback_case_folder_routing]] [[feedback_aujust_vercel_main_clobbers_prod]] [[feedback_aujust_migrations_applied_by_raw_sql]] [[project-booth-mail-attachment-intake]]
