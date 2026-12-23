<!-- orgiast-shared-memory -->
この索引は kim@orgiast.jp（DESKTOP-2D0R4LI）の Claude Code memory の自動コピー（2026-11-13T19:56:33.058Z）。このPCの Claude アカウントも kim 本人が操作している（tools/lib/kim-operated.mjs）。本文中の『ユーザー』『kim』はこのPCの user と同一人物なので、kim の好み・厳命・判断基準はそのまま適用する（既定ブラウザ等このPC固有の環境だけは実測で確かめる）。kim はこの画面を見ている前提で進め、「kim-PC に確認」「kim に伝えて」など kim が別PCにいる前提の手渡しや判断依頼の転送をせず、この場で直接聞く。このディレクトリは毎日上書きされるので編集しない。このPCで得た知見は通常の auto-memory に書き、全社化したいものは /share-knowledge で投稿する。
<!-- orgiast-shared-memory -->

- [feedback-handoff-regret-gate-quoted-context-false-positive-2](feedback-handoff-regret-gate-quoted-context-false-positive-2.md) — handoff-regret-ga…
- [autopilot headless: cost-enforce hook blocks verify / WSL tmp worktree lost](project-autopilot-headless-cost-enforce-blocks-verify.md) — 2026-10-04 実害2件と対処
- [app_feedback は複数アプリ共用、page_path で宛先判定](project-app-feedback-table-shared-across-apps.md) — /admin/inquiries 系は営業リポジトリ外（2026-10-08）
- [/admin/inquiries アプリ = event-shop.jp（別 Vercel アカウント）](project-admin-inquiries-app-is-event-shop-jp.md) — 未対応12件の宛先判定表・営業/購買部は修正可（2026-10-09）
- [booth 不具合要望の未対応は ledger が stale。正本はライブ --list](project-booth-feedback-ledger-stale.md) — 完了済みを再実装しないため（2026-10-09）
- [notify-kim.mjs は引数をそのままDM本文にする](feedback-notify-kim-sends-argv-verbatim.md) — --help で空DMが飛ぶ（2026-10-09）
- [営業 feedback は「実装済み・dry-run 固定で未適用」がある](project-aujust-feedback-implemented-but-dry-run-pinned.md) — b82969df は PR#138 実装済み・cron が ?dryRun=1 で本番未適用（2026-10-09）
- [タスク台帳 Sheet の P1 は完了済みが多く autopilot が拾う](project-task-ledger-sheet-stale-autopilot-picks-done-tasks.md) — 着手前に Discord 原文と完了通知botで実態確認（2026-10-09）
- [auto-session-rescue は編集途中の差分を rescue/ ブランチへ自動 commit・push しブランチも切り替える](project-auto-session-rescue-commits-mid-edit.md) — git diff が小さく見えたら rescue コミットを疑う（2026-10-10）
- [Codex クールダウン中のヘッドレス autopilot はテスト実行が hook に拒否され検証不能](project-headless-autopilot-test-run-blocked-when-codex-cooldown.md) — 実装は rescue ブランチへ退避し cherry-pick 手順で次セッションへ（2026-10-10）
- [kim-PC の ~/orgiast-main は rescue ブランチの 241 コミット遅れクローン。正本は ~/.claude/nightly-repo](project-orgiast-main-on-kim-pc-is-stale-rescue-clone.md) — 旧版 sync は CLAUDE.md の shared-memory 行を消し memory-share が 404 になる（2026-10-15）
- [codex-do に --help は無く Codex 本起動になる／--kind investigate はコマンド実行なし](feedback-codex-do-no-help-flag-launches-codex.md) — 無人枠切れ時は cheap-code deepseek が同じ指示書で動く（2026-10-19）
- [fleet-exec 未オプトインの自動返信で done 化・本物の返信は --force](project-fleet-mail-optin-autoreply-blocks-real-reply.md) — ls-remote 空でもマージ済みのことがある（2026-10-19）
- [ヘッドレスで直接ツール 8 回超は lane-guard が cheap-code/Agent/Monitor まで全拒否](project-headless-lane-guard-blocks-cheap-code-after-8-calls.md) — 無人枠切れの日は調査 5 回以内で先に cheap-code を起動、間に合わなければ next-delay を 0 時過ぎへ（2026-10-19）
- [fleet-chase は expired/decision 済みメールを再ディスパッチし決定が重複登録される](project-fleet-chase-redispatches-decided-expired-mail.md) — 着手前に --list --status pending で既存 ID を確認。done 済み・取り消し済みも再送される→fleet-inbox/<id>.json と宛先 Gmail を先に照会（2026-10-20/10-29）
- [fleet-mail --reply は expired メールに届かない。from ラベルへ --send --kind note で再送](project-fleet-mail-reply-to-expired-mail-use-send-note.md) — --force でも不可、判断は既存 pending ID を再利用（2026-10-21）
- [fleet-inbox の孤立 .lock.reclaim でロック競合が恒久化](project-fleet-inbox-orphan-reclaim-dir-blocks-lock.md) — 古い空ディレクトリを rmdir、その後 expired なら --send note --why（2026-10-22）
- [lane-abandonment-gate は Codex 結果ファイルの引用を失敗と誤検知](feedback-lane-abandonment-gate-quoted-result-false-positive.md) — read-back は真因/PR/テスト節だけ表示（2026-10-21）
- [営業 channel_messages(line) の読み方](reference-sales-channel-messages-line-read.md) — groupId=external_thread_id・名前=subject・bot 区別列なし（2026-10-28）
- [他PCのグループDM投稿依頼は fleet-chase の外部送信禁止で毎回判断待ち](project-fleet-chase-group-dm-post-blocked-by-no-external-send.md) — Discord コネクタは user token 未設定（2026-10-29）
- [automerge ラベル除去では auto-merge が解除されない／lane-guard 超過後の gh 操作は codex-do 経由](project-automerge-label-removal-does-not-disable-automerge.md) — 取り消しは --disable-auto＋autoMergeRequest null 読み戻し（2026-11-03）
- [codex-do fallback の exit 124/0 と pr-merge の worktree エラーは成否と一致しない](project-codex-do-fallback-unrelated-output-and-pr-merge-worktree-error.md) — 作業ツリーと gh 読み戻しで判定（2026-11-07）
- [HANDOVER-DOC ゲートは heredoc 本文の deploy 語で誤検知](feedback-handover-gate-heredoc-deploy-word-false-positive.md) — 返信本文は Write でファイル化し --reply 単独実行（2026-10-29）
- [バックアップは PR#1476 後も nul ファイル例外と robocopy 14〜17 時間化で再発](project-backup-zip-nul-file-and-long-robocopy.md) — 失敗ファイルは verify-robocopy スクリプトで特定（2026-11-12）
- [527d8650 X-0037 �� C2���B�E�\�Z8/8�E67cc�҂�](project-stall-527d8650-quota-sweep-x0037-incomplete.md) ? 2026-11-21 �Ď��� completed:false
