---
name: project-stuck-dialog-watch
description: "「'node' を開くアプリの選択」等の操作停止ダイアログは OrgiastStuckDialogWatch が5分ごとに検知・証拠保存・自動クローズ・kim通知。止まった作業は stall-scan.mjs で一覧"
metadata:
  node_type: memory
  type: project
  originSessionId: 426dd990-65e9-4b50-8569-b3b4c50148fc
  modified: 2026-10-26T07:16:11.900Z
---

2026-10-17、kim-PC に OpenWith.exe -Embedding（「'node' を開くアプリを選択」）が22個、作業用004(kimko-PC)にも同じものがたまり、kim のスクショで初めて発覚。親は DCOM svchost で、ShellExecute で拡張子のない node を開いたことは確定。2026-10-26 に監視の記録（10/18 の6件）から原因を確定: WSL から起動された PowerShell（Codex のテスト実行）の PATH に Linux 版の拡張子なし node が入り、旧版 nightly-bootstrap.ps1 の `& node` / `Get-Command node` がそれを掴んだ。#838（4か所）と #1137（344行目）で `.exe` 限定に修正済み。Windows で node を解決するときは必ず `-CommandType Application` + Extension '.exe'。

対策（PR #838 merged）: `tools/stuck-dialog-watch.mjs`（タスク OrgiastStuckDialogWatch、5分ごと・290秒ループ・2秒間隔）。証拠は `~/.claude/logs/stuck-dialog/YYYY-MM-DD.jsonl`（直前15秒に起動したプロセス＋親の系列＋実行中の Orgiast* タスク）。bare `node` の ShellExecute は no-bare-node.test.mjs で禁止。止まった作業の診断は `node tools/stall-scan.mjs`、手順書は docs/stall-triage.md。副産物: fleet-mail の Windows EPERM で更新が消える不具合を #843 で修正。

**Why:** user に指摘されるまで GUI のダイアログに誰も気付けなかった。
**How to apply:** 「アプリの選択」やエラーダイアログの話が出たら、まず stuck-dialog の jsonl の candidates から起動元を特定する。止まっている作業は stall-scan で調べる。[[feedback_minimize_user_work_absolute]]
