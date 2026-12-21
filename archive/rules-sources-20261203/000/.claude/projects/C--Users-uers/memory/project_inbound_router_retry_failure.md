---
name: project_inbound_router_retry_failure
description: InboundRouter/DelegationRatioWatch/EstimateTabHiddenWatch の未修復 failed の原因（11/24 確定）と Codex 指示書の場所
metadata:
  node_type: memory
  type: project
  originSessionId: 25dd76bf-ba7f-4be3-b2f5-6d42c58f957d
  modified: 2026-11-24T22:35:50.180Z
---

2026-11-24 16時台の無人セッションで原因確定。指示書: `C:/Users/uers/Downloads/codex-briefs/inbound-router-delegation-estimate-task-failures.md`（Codex 未実行、11/24 20:25 JST 以降に codex-do）。

- InboundRouter: `retryDispatches` に try/catch が無く、toho ルート（宛先 作業用999）への再送失敗で毎時 run 全体が failed。`safeCode` が message を捨てるのでログは `read_failed` としか出ない。再送失敗では attempts が増えず abandoned にもならない＝東邦鋼業メール1件が未配送のまま。
- DelegationRatioWatch: kim-inbox 通知 ETIMEDOUT で exit 1（上流は [[project_kim_inbox_lock_bloat_recurrence]]）。Claude/Orgiast の2名で重複登録（削除は kim 許可制）。
- EstimateTabHiddenWatch: ラッパー 150秒打ち切りの推定。
- beeper 誤検知は PR#2664 で解決済み（[[project_beeper_gateway_start_refused_false_failure]] は不要）。

11/24 21:1x 無人: InboundRouter 分だけに絞った指示書 `Downloads/codex-briefs/inbound-router-retry-catch-only.md`、worktree `~/.claude/wt-inbound-retry`（branch fix/inbound-router-retry-catch）を用意。codex-do は Codex quota_wait・代替全滅で exit 3（差分なし）。auto-progress で 11/25 01:40 JST 以降に再委譲を予約済み。

11/25 02:xx 無人: openrouter-code（qwen3-coder）で実装→監督が残ったデバッグ console.log と dryRun:true のテスト不備を差し戻し、2回目で完成。Windows 20/20 pass。PR #2703 作成・auto-merge 設定済み（CI test/test-posix 合格、Windows test 1本待ち）。auto-progress check 登録済み。残: マージ後に inbound-router.log 最新行が failed でないこと＋unattended-job-audit で消えたか確認。本番 CLI の `--dry-run` は13分無出力で打ち切り（原因未調査）。cursor-agent は今回も hook 混線で hook_blocked。pr-land は「現在ブランチ=作業ブランチ」前提で nightly-repo からは使えず、worktree へ cd すると STALE-WORKTREE で止まる→ gh pr create＋gh pr merge --auto で代替。

11/25 03:0x 無人（グロボ深夜3時）: PR#2703 は 11/25 02:41 JST MERGED・nightly-repo に 2c63fc79 反映済み。02:41 の実行はまだ旧コード（failed/read_failed）。新コード初回は 02:56:38 開始で、03:04 に東邦宛の新着 LINE 3件の依頼文（prompts/toho-…-81268.txt）まで進んだ＝再送失敗で止まらなくなった。ただし 03:16 時点でも終了せず（コード内の13分予算超過）、03:11 の回は locked。state.json は開始時保存のまま（東邦宛の日本テクノ案内メールは attempts 0/failed）。未確認: 02:56 回の最終 status 行と unattended-job-audit。新たな疑い: spawnSync の90秒 timeout が孫プロセス保持で効かず run が長時間化（fleet-mail --send か llm-ask）。このセッションは lane-guard で Bash・Monitor 全拒否になり確認を打ち切った。
次: inbound-router.log の 02:56 回の行と durationMs を見る。13分超なら予算超過の原因調査を Codex へ（指示書未作成）。

11/25 03:3x 無人: PR #2703 は 02:41 JST マージ・nightly-repo 反映済み（タスク \OrgiastInboundRouter、14分間隔）。ただし 02:56:38 の回が runner-lock を握ったまま 30分以上ログ無し（03:11/03:26 は locked）＝本番の実行が長時間止まっている疑い（dry-run の13分無出力と同根の可能性、差分自体はハングを起こさない内容）。run-hidden.vbs は2時間（04:56:38）で stale ロックを自動回収する。node プロセスのコマンドライン確認は PowerShell Get-CimInstance が承認要求で止まった。openrouter-code の調査結果は実ログと食い違い（捏造）→不採用。効果判定は 05:0x 以降の inbound-router.log 最新行で行う。

11/25 03:00 無人で効果確認済み: PR#2703 は 11/25 02:41 JST マージ。修正後初回（02:56 開始）は滞留分の振り分け47件で約64分かかり、結果は status=partial（failed 解消）。後続3回は locked でスキップ。東邦メールの再送は attempts=1・lastError 記録あり（以前は増えなかった）。宛先の作業用999（DESKTOP-BDOAK99）へ fleet-mail が exit 5 で届かない問題は別件として残る。

11/25 04:1x 無人: exit 5 の原因を確定。fleet-mail の looksLikeInstallRequest（/設定変更/ 等）が、転送本文に引用した日本テクノ案内メールの「設定変更画面」に一致（state.json の pending-toho-1795495298996 の lastError）。修正方針: 外部本文を `<<<QUOTED-EXTERNAL`〜`QUOTED-EXTERNAL>>>` で囲み、ガード判定から除外する。指示書 `Downloads/codex-briefs/fleet-mail-install-guard-quoted.md`、worktree `~/.claude/wt-fleet-guard-quoted`（branch fix/fleet-mail-install-guard-quoted）。qwen の未コミット差分は不合格（行頭空白でマーカーが一致しない・終端なしで全文を捨てる・テストなし）で、差し戻し内容は指示書に追記済み。Codex は 07:08 まで cooldown のため、それ以降に再委譲する。

11/25 04:2x 判定: 02:56 の回は 04:00 に終了、status=partial（failed 解消＝PR #2703 は効いた、エラー本文も見えるようになった）。ただし durationMs=3,817,587（64分）。47件の再送が fleet-mail --send の90秒タイムアウト（fleet_mail_null、beacons 取得失敗）で直列に詰まり、後続4回が locked。東邦鋼業1件は未配送のまま（attempts 加算中→3回で abandoned）。次の修正指示書 `Downloads/codex-briefs/inbound-router-retry-time-budget.md`（時間予算・件数上限・タイムアウト連鎖打ち切り）、next-session に【夜間】で登録。

11/25 07:1x〜07:3x 無人: Codex がマーカー除外方式も参照ID方式も「安全ガードの迂回」として実装を拒否（妥当・他AIの安全判断を優先）。kim-inbox ask ki-20261124223539-1c16 で方針待ち（推奨: ガード抵触は再送せず kim-inbox に要確認として積む）。作業ツリー wt-fleet-guard-quoted には qwen の不合格差分が残ったまま（未コミット）。cursor-agent は hook 不具合で空振りしても codex-do が成功判定するため、Codex を使う時は環境変数 CODEX_DO_SKIP_CURSOR_AGENT=1 を付ける（--lane auto だけでは回避できない）。

**Why:** run-hidden.vbs の主ログがロック中だと出力は `logs/<名前>.locked-*.log` に分かれる。主ログだけ見ると原因を見落とす。
**How to apply:** 定期タスクの失敗調査では `.locked-*.log` も読む。PR 着地後は `unattended-job-audit.mjs --dry-run --json` で findings から消えたか確認。
