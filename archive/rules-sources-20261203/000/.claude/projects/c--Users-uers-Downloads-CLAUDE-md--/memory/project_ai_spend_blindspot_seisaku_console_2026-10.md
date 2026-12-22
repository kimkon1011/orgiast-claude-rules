---
name: project-ai-spend-blindspot-seisaku-console-2026-10
description: 2026-10-17 発覚。seisaku-team@ 名義の別 Anthropic Console 組織「よろしくお願いします。's Individual Org」で 7/7 から毎日自動チャージ（直近100通 $4,240、7/7〜7/9 に100通）。監視 Admin キーは別組織「オージャスト」しか見ておらず3か月見逃し。対策=Gmail 領収書の全アカウント日次スキャン + api-billing-guard + 委譲ガード常時 deny
metadata:
  type: project
  originSessionId: 154a43b7-cbd4-408e-8e0f-87b0f7d1ee4e
  modified: 2026-11-04T13:21:51.815Z
---

## 事実（2026-10-17 実測）
- kim のスクショ: seisaku-team@ で `platform.claude.com/settings/billing` →「クレジット付与」$22/$16.92/$22/$17.15/$12.02/$11.12…（請求書番号 XLMPYMCP-0056〜0072）。
- Admin API（`~/.claude/cost-monitor.env` の `ANTHROPIC_ADMIN_KEY`）の組織 = **オージャスト**（id 72a89cff…、メンバー kim@ admin / m.kanau@ developer のみ、API キー3本: orgiast-weekly-bot / anniversary-mail / assign）。10月の cost_report は日額 $0.5〜8.9（MTD 約 $53）。**seisaku-team@ の組織はここに無い。**
- seisaku-team@ の Gmail（`tools/gmail-search.mjs --user seisaku-team@orgiast.jp`、DWD）: Anthropic 領収書 201 通。2026-07-07〜07-09 に 100 通、07-10〜10-17 の 100 通で **$4,240.66**（7/11〜15 $2,945、以後 $10〜60/日、10/16 $78、10/17 $55）。組織名「よろしくお願いします。's Individual Org」。カード Visa 5406 → JCB 7945 → 1109。10/16〜17 は決済失敗→Auto-reload paused→API access turned off（out of usage credits）を3回繰り返し。
- kim@ の領収書は「Auto-recharge credits」$11〜22 を数日おき（60日で $190）＝オージャスト組織（監視済み）。
- 古川PC（label 古川龍慶のノートブックコンピュータ、username furukawamiho、Mac）: フリートシート最終報告 2026-10-07、mainModel claude-sonnet-5、委譲率 5.9%、fleet-pc-map 未登録で fleet-mail 宛先解決不可。10/09 に Team から削除済み（退職 10/31）。
- 学会協賛ナビ（gakkai-sponsor.vercel.app、`CLAUDE.md配布/学会協賛メディア/web`）は `/api/internal/generate-article` と日次ルーチンがサーバー側 `ANTHROPIC_API_KEY` で Claude を呼ぶ＝定常 $10〜20/日の候補。どのキー/組織かは Console UI でしか確認できない（未確認）。

## なぜ3か月見逃したか
1. 監視は「Admin キーを持つ1組織」だけ。Console 組織はメールアドレスごとに勝手に増える。
2. 払った額（領収書・決済失敗通知）が seisaku-team@ の受信箱に溜まるだけで、人も Claude も読まなかった。freee は月次で遅く、`ai-cost-unify` の freee 取得は有人セッション限定。
3. Claude Code を Console/API キーで動かしても検知する hook が無かった。
4. 委譲ガードは block 条件付き・Fable/Opus 限定・override ファイルで解除可。Sonnet 100% の PC は素通り。

5. 2026-08-17 の memory「Dev API は月 $50＝問題なし」が誤った安心材料になり調査が止まった。
6. freee 明細（2026-08-30）に ANTHROPIC 590件・7月 ¥120万 が出ていたのに、突合ツールが「配分しない」設計で Admin API と比べなかった。
7. 2026-09-16 に Team と Console の上限到達が同日に起き、kim@ 宛の Team 側だけ対処。共有受信箱 seisaku-team@ の 201 通は全部未読。
8. Console 組織は 6/27「Higher rate limits」・8/28「cache hit rate low」の通知どおり6月から稼働。
9. 2026-10-09 に古川さんを Team から外した時に代替手段を渡さず、翌週から Console の手動クレジット購入が始まった。本人 PC は fleet-pc-map 未登録。
10. 組織指示（claude.ai）に禁止・停止・解除条件が無かった → 2026-10-17 に全文差し替え案を kim に渡した（手順ページ②）。

## 対策（PR 2本 + 組織指示 + 手作業1回）— PR #847 / #848 は 2026-10-17 main マージ済み、kim-PC は converge 済み（settings に api-billing-guard ×3 / claude-impl-approval / lane-guard）。手順ページ: デスクトップ「AI従量課金の封じ込め_手順（kim用）.html」、Admin キー登録は「seisaku Console 監視キーを登録（ダブルクリック）.cmd」
- PR A（`feat/ai-spend-universal-guard`）: `tools/ai-receipt-scan.mjs` + `ai-receipt-accounts.json`（全アカウントの Gmail 領収書を日次集計、新規課金源/48h バースト/決済イベント/月 $100 超を DM）、`cost-report.mjs` 複数 Admin キー（`ANTHROPIC_ADMIN_KEY_<LABEL>`）、`budget-status.mjs` に領収書ベースの行、ONBOARDING §2.8.5 / §1.18 / 付録、CLAUDE.md.template。
- PR B（`feat/ai-spend-hooks-hardening`）: `api-billing-guard.mjs`（従量課金ログインで全ツール deny）、`claude-impl-approval.mjs`（`[CLAUDE-IMPL-OK]` / `[LANE-OK]` / `[API-BILLING-OK]` を user プロンプトからだけ発行、60分・セッション限定）、lane-guard 全モデル化、delegation-warn / bash-delegation 常時 deny、override ファイル・クールダウン自動解除の廃止、model-agent-guard の実装サブエージェント deny、hook-selfcheck / register-hooks / setup-manifest。
- 残る手作業（Console UI 限定）: seisaku-team@ でログインして ①Settings → Limits に月間上限 ②Billing の auto-reload を上限付きに ③Admin keys で監視用キー発行 → keyserve に `ANTHROPIC_ADMIN_KEY_SEISAKU` ④API keys で不要キーを archive ⑤Members に kim@ を Admin 追加。claude.ai Team 設定の組織指示に「Claude 単独実装禁止・従量課金ログイン禁止」を追記。

## 無人運転の実測（2026-10-18）
- OrgiastCostImproveLoop（毎日 07:20・StartWhenAvailable）が 10/18 は動かず、領収書スキャンは無人で未実行だった。手動実行で組み込み経路は動作確認済み（台帳更新・報告に領収書節）。
- PR #874: `ai-receipt-scan --if-stale 30 --notify` を SessionStart の cost-loop から 20h ガードで背景起動（夜間が止まった日を埋める）、スキャン失敗・未計測・台帳 36h 超は `measurement_untrusted` 違反として朝の報告と DM に必ず出す、SA 鍵の無い PC は `skip: no-sa-key`。

## 2026-11-04 更新（kim「最新情報に更新して。ワンパスワードも入った」）
- 古川さんの回答（Discord DM 2026-10-22 21:53、本人）: 「17日の朝に足りなくなり、金社長が手動チャージしてくれました。それ以外はわたしは行っていません。使用していたのは A（Claude Code）。学会獲得の情報収集の件数が多くなったとき」→ 10/16〜17 の One-time credit purchase は **kim 自身の操作**。古川さんは seisaku-team@ の Console で Claude Code を使っていた。
- 課金は止まっていない: seisaku Console 組織の領収書は 10/17〜11/03 で $242（11/01 $22・11/02 $11・11/03 $23）。古川さん退職（10/31）後も日 $11〜23 続く＝学会協賛ナビ（Vercel、サーバー側 ANTHROPIC_API_KEY、Sonnet 4.6）の日次ルーチン・outreach・記事生成が主因の可能性が高い（Admin キー未登録のためキー別内訳は未確認）。月換算 $400〜600。手順ページの「月間上限 $30」はこの組織には低すぎる（kim の組織の実測から置いた値）→ 上限は「学会協賛ナビをどうするか」の判断とセットで決める。
- 手順ページ①〜②は未実施（cost-monitor.env に ANTHROPIC_ADMIN_KEY_SEISAKU 無し、SessionStart で extra usage ON の警告が継続）。
- 1Password: デスクトップアプリ稼働中、CLI `op` 2.41.1 は winget 導入済み（PATH 未登録、実体 `%LOCALAPPDATA%\Microsoft\WinGet\Packages\AgileBits.1Password.CLI_…\op.exe`）。アカウント orgiastinc.1password.com / kim@orgiast.jp、vault `Employee`（1,974 件）と `Claude-Machine`。`op vault list` がアプリ連携で通る＝Claude から資格情報を読める。これで Console の①（上限・Admin キー・メンバー追加）を Playwright＋seisaku-team@ の Gmail(DWD) のサインインリンクで自動化できる見込み（新セッションで実施）。
- 無人ジョブ監査は PR #1101 で本番稼働済み（92 テスト・実機 dry-run 55 タスク発見）。

## 派生（kim 2026-10-18）: 無人ジョブの自己監査・自己修復を全PC共通機能に
「聞かれなくても自身で監査して発見・解決する機能を、全PC・全アカウントの Claude Code に」。設計: スケジュールタスクを自動発見し、トリガーから期待周期を導出（手書き期待値に頼らない）→ missed / failed / disabled_required / missing_required / artifact_stale を判定 → 1日1回 Start-ScheduledTask / Enable / converge で自己修復 → 次回監査で未修復なら kim に DM（token の無い PC は fleet-mail で kim-PC へ）。実行経路は SessionStart の lane-health（6h ガード）＋ fleet-agent の15分周回（ヘッドレスPC）＋ nightly-health。指示書 `docs/specs/unattended-job-audit-spec.md`、worktree `Downloads/rules-wt-audit`、進捗は `~/.claude/next-session.md` 先頭 TODO。

**How to apply:** AI 費用の話で「Admin API で見た」と言う前に、領収書台帳 `~/.claude/ai-receipts.jsonl` と組織別の内訳を見る。Console 組織・カード登録は seisaku-team@ 等の共有アカウントに作らない。関連: [[project_cost_monitoring]] [[feedback_cost_monitor_overstates_use_console_billing]] [[feedback_zero_cost_may_mean_unmeasured]] [[feedback_absence_in_claude_logs_is_not_absence]] [[project_ai_cost_unify]]
