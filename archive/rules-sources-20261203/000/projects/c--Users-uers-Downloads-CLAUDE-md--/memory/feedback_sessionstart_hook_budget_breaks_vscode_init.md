---
name: feedback-sessionstart-hook-budget-breaks-vscode-init
description: "VSCode拡張の \"Subprocess initialization did not complete within 60000ms\" は認証でもネットワークでもなく SessionStart フックの合計時間超過"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5577a9ff-b1c2-4a4b-9be8-365ba889acee
  modified: 2026-10-12T15:40:37.203Z
---

Claude Code VSCode 拡張が全タブで `Subprocess initialization did not complete within 60000ms — check authentication and network connectivity` を出したら、**メッセージを信じて認証やネットワークを調べない**。真因は SessionStart フックの合計実行時間が初期化上限 60 秒を超えたこと（2026-09-12 実測・kim-PC）。フックは増え続けるので誰も合計を見ておらず、上限を越えた日から全タブで再現する。

**Why:** 表示されるメッセージが原因を誤導する。実際は認証もネットワークも正常だった。初期化には SessionStart フック全部と MCP 接続が乗る。

**How to apply:**
- 合計を測る: settings.json の SessionStart を1本ずつ `echo '{"hook_event_name":"SessionStart","source":"startup"}' | node <cmd>` で回してミリ秒を足す。
- 2026-09-12 の実測: `setup.mjs --converge` 45.6s / `claude-cost-reporter.mjs` 18.9s / `tool-adoption-check.mjs --fix` 10.0s = 合計93s。
- 直し方は timeout を削ることではなく**裏回し**。副作用だけで出力の要らないフックは `~/.claude/hooks/bg-launch.mjs`（detached spawn + stdio ignore + unref で即 exit 0）経由にする。出力が user に見えるフックは cache-first（キャッシュ即出力＋再計算は裏）にする。
- 修正後の確認は**新しいタブを開くこと**。開いているタブは起動時の状態を表示し続けるのでエラー表示は消えない。
- **2026-10-13 実測（ルール違反の実害）**: additionalContext を返すフックを bg-launch に包むと `stdio:"ignore"` で stdout ごと捨てられ、通知が**無音で消える**（kim-PC で6本該当: plaud-renewal-notice.mjs / aug1-segment-mail-reminder.ps1 / session-triage-hook.ps1 / secretary-poll-resume.ps1 / get-reply(-ies)-on-session-start.ps1）。Plaud の認証失効通知は 2026-09-11 を最後に一度も届いておらず、失効に気付けない状態だった。この6本は「重い処理は Start-Process で裏送り済み＝bg-launch に遅延削減効果なし」で、包んだ瞬間に配送だけ壊れる。**裏回しは「stdout を誰も読まないフック」限定**。
- **検出法（機械的）**: セッション transcript (`~/.claude/projects/*/<session>.jsonl`) の SessionStart `hook_success` レコードには `command` と `stdout` が入る。direct 実行なら stdout に `hookSpecificOutput` が入り、bg-launch 経由なら stdout が空でレコード自体も出ない。過去に配送されていた証拠は `"cmd= node \".../plaud-renewal-notice.mjs\""` + `stdoutLen>0` の有無で比較できる。恒久策（未実施）: スクリプトが `hookSpecificOutput` を含むのに bg-launch で包まれていたら `hook-budget-check.mjs` が警告する。
- 関連: [[feedback-mcp-npx-start-times-out-on-windows]] [[project-hook-process-pileup-2026-09-11]] [[feedback-subagent-done-report-needs-independent-verify]]
