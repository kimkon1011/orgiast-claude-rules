---
name: feedback-sandboxed-bash-cannot-spawn-windows-exe
description: Bash tool 配下の node は cmd.exe / powershell.exe を実体があっても spawn できない。次セッション自動起動は PowerShell tool から撃つ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 01682495-321b-4638-8e55-50f7c261982c
  modified: 2026-09-17T10:06:52.380Z
---

Claude の **Bash tool から起動した node は、Windows の exe を spawn できない**。`fs.existsSync('C:\\WINDOWS\\system32\\cmd.exe')` は `true` を返すのに `spawn ... ENOENT` になる（2026-09-17 実測。`powershell.exe` も同じ）。PATH の問題ではなくサンドボックスの実行制限なので、**フルパス指定でも ComSpec でも直らない**。

**Why:** `/session-close` の最後に `close-session.mjs` → `next-session-launch.mjs` が VSCode の新タブを開くが、Bash tool 経由で走らせると毎回 `[next-session] スキップ: 起動に失敗しました (spawn cmd.exe ENOENT)` になり、user に「新しいタブを開いて `/session-start` と打って」と頼む羽目になる＝[[feedback_minimize_user_work_absolute]] 違反。原因を PATH と誤診して修正しても直らない。

**How to apply:**
- 次セッションのタブ開きが `ENOENT` でスキップされたら、**PowerShell tool から直接撃つ**（これは通る。実測 exit 0）:
  `& "$env:LOCALAPPDATA\Programs\Microsoft VS Code\bin\code.cmd" --open-url "vscode://Anthropic.claude-code/open?prompt=%2Fsession-start"`
- 一般化: Bash tool 配下の node スクリプトが外部 exe を起動する設計になっていたら、**その経路は Claude のセッション内から実行できない**と考える。exe 起動が要る処理は PowerShell tool 側に置くか、cron / 非サンドボックスの入口から走らせる。
- 逆に、`existsSync` が true なのに ENOENT が出たら PATH やフルパスを疑う前にこの制限を疑う（2026-09-17 は ComSpec 解決 → PowerShell フォールバックと2段直しても両方 ENOENT で、原因はここだった）。
- 関連: [[feedback_handoff_regret_root_cause_every_time]]
