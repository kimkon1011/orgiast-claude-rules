---
name: feedback_vscode_idle_claude_sessions_burn_cpu
description: 「無人ジョブが子プロセス生成前で止まる」「pwsh 起動に 80 秒」の真因は VS Code 内で放置された idle の Claude Code セッション（claude.exe）が各 CPU 半コアを常時消費すること。診断は Get-Process の CPU 差分 5 秒、処置は idle ≥3h の停止（process-hygiene CPU ゲート PR #1262）
metadata:
  type: feedback
  originSessionId: f923d4e6-5bc2-456e-beeb-7d538cc05b0f
  modified: 2026-10-28T19:12:40.169Z
---

2026-10-29 夜間点検（kim-PC）で、タスクスケジューラの無人ジョブ（quota-sweep・discord-autoreply・schedule-sync・process-hygiene 自身）が「子プロセスを作る直前で止まる」症状の真因を特定した。

- **真因**: VS Code 拡張ホスト（Code.exe node service）配下の `claude.exe`（対話セッション）が 28 本残り、`claude agents --json` では全部 `idle`・transcript 最終更新 5〜50 時間前なのに、**各プロセスが 5 秒間に 2.3〜3.1 CPU 秒（1 コアの約 50%）を常時消費**。合計で 16 論理コアの 81%、`Win32_Processor.LoadPercentage`=100、pwsh の起動（プロセス生成→スクリプト開始）が 80.5 秒。ほかに 4 日ハングした `node --test`、親を失った `python -`（83,000 CPU 秒）、tail/grep 孤児 29 本も残っていた。
- **既存の衛生機構が効かなかった理由**: `process-hygiene.mjs` の vscode-claude-idle は「コミット空き < 16GB」のメモリゲートと 720 分閾値（今回は空き 19GB）。しかも自身の `spawnSync powershell` が 30 秒で ETIMEDOUT。`ClaudeNightlyReloadVSCode` は「退避セッション無し」で毎晩 SKIP。
- **処置**: idle かつ transcript 3 時間以上未更新の 25 本 + transcript 無しの 3 本を `Stop-Process`。cmd 起動が 0.38 秒に回復。恒久策 = process-hygiene に CPU ゲート（LoadPercentage ≥ 90 ×2 → idle 180 分・cpu5s ≥ 1.0 秒だけ停止・kim へ 1 回通知、採取 timeout 240 秒）を追加（PR #1262、全PCへ converge 配布）。

**Why:** 「詰まり」を個別ジョブのバグとして追うと見つからない。CPU 飽和はジョブ側のログに何も残さず（spawn が遅いだけ）、メモリは空いているのでメモリ系の監視も鳴らない。

**How to apply:** 無人ジョブが揃って止まったら、まず `(Get-CimInstance Win32_Processor).LoadPercentage` と「Get-Process の TotalProcessorTime を 5 秒おきに 2 回取った差分の上位」を見る。`claude.exe` が上位を占めていれば `claude agents --json` で idle を確認し、transcript が 3 時間以上古いものから止める（セッションは `/resume` で戻る）。診断スクリプトは `~/.claude/security-audit/20261029/diag-cpu.ps1` と `fix-sessions.ps1`。

関連: [[project-orgiast-security-handbook]] [[feedback_codex_background_bash_10min_kill]]
