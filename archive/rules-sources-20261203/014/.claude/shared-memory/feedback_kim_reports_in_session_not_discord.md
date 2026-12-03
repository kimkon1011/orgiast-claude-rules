---
name: feedback_kim_reports_in_session_not_discord
description: kim への報告は Discord 禁止（DM・claude-code チャンネル・webhook すべて）。セッション内で提示し kim-inbox 台帳で返答を回収しきる。全PC全アカウント（kim 2026-10-27 厳命）
metadata:
  node_type: memory
  type: feedback
  originSessionId: ad752651-eaad-40ee-b764-2ab83417ab4c
  modified: 2026-11-02T07:29:51.386Z
---

kim への報告・判断依頼・完了通知を Discord（Bot DM、claude-code チャンネル 1508437329247862794、webhook）に送ってはいけない。例外は `config/kim-discord-allowlist.json` に kim が登録したカテゴリだけ（初期は空）。

**Why:** Discord 報告が多すぎて kim は読まなくなり、報告が破綻した（kim 2026-10-27）。「流れて消える」経路では判断依頼が回収されない。

**How to apply:**
- kim 宛の内容は **このセッションの応答に全文を書いて提示**し、kim の返答を会話で受け取る。
- **実装状態（2026-11-02）**: PR #1279 `feat/kim-inbox` で実装済み・マージ待ち。進行状態は [[project_kim_inbox_rollout]]。マージ前の PC では `tools/kim-inbox.mjs` が無いので、存在を確認し、無ければ報告はセッションの応答と auto-progress の台帳で回収する。
- **「自動で進捗が来ない」の直接原因（2026-10-29〜11-02 実害）**: 末尾を「この後の自動進行: なし（テスト完了通知で続行）」「このセッション: まだ閉じない（作業中…）」で終えるとゲートを素通りし、auto-progress 台帳に行が無いまま夜間の ClaudeNightlyReloadVSCode でセッションが落ち、4 日間だれも拾わなかった。**作業中のまま終えるときは必ず `node tools/auto-progress.mjs --add-check --session <id> --check "<達成判定>" --deadline +3d --label … --next-claude …` を登録する**（Monitor / バックグラウンド実行 / 「通知で続行」はセッションと共に消える）。ゲート側も PR #1279 で `AUTOPILOT-IN-PROGRESS-NEEDS-CHECK` として塞ぐ。
- セッション外（hook・cron・他PC・無人実行）からは `node tools/kim-inbox.mjs --add --kind ask|info --body-file <f>`（notify-kim / discord-dm / notifyArrival は内部でここへ回る）。ask は `--answer <id>` で記録するまで毎プロンプト再提示、info は伝えたら `--seen <id>`。
- セッションを閉じても台帳 `~/.claude/kim-inbox/` に残り、次セッションの SessionStart/UserPromptSubmit hook が再提示する。**クローズを止めて回収する方式は採らない**（自動クローズと衝突する）。session-close では未回収件数を next-session.md「未決」に1行入れる。
- 非 kim 席（他PC・他アカウント）の項目は fleet-mail で kim-PC へ転送され、kim-PC の台帳に取り込まれる。
- PreToolUse hook `kim-discord-report-gate` が kim 宛 Discord 送信（MCP・curl・Invoke-RestMethod）を deny する。拒否されたら kim-inbox へ回す。言い換え再試行はしない。
- 関連: [[feedback_always_close_with_next_and_autopilot]] [[feedback_show_sent_content_in_chat]] [[feedback_never_handoff_doable_work]]
