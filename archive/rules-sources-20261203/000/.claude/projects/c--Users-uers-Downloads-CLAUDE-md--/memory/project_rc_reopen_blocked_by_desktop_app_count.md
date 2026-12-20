---
name: rc-reopen-blocked-by-desktop-app-count
description: "2026-11-13 全セッションの RC が外れたまま半日復旧しなかった真因 = 自動復旧の claude.exe 本数ガードが Claude デスクトップアプリの Electron 11 プロセスまで数えていた。PR #1987 で除外済み。残課題は本数上限そのものと死んだタブ"
metadata:
  node_type: memory
  type: project
  originSessionId: f53357c3-77b5-4843-8549-5a2a97bcdc4d
  modified: 2026-11-13T02:52:59.854Z
---

2026-11-12 20:52 頃、kim-PC の VS Code Claude セッションが一斉に落ちた（きっかけは未確定。拡張ホストの UNRESPONSIVE と Claude デスクトップアプリのハング 20:54 を同時刻に観測）。

**復旧しなかった理由（確定）**: `tools/reopen-lost-sessions.mjs` の loadGuard（上限 10）と `next-session-launch.mjs`（上限 12）が `tasklist` の claude.exe を全部数えていた。Claude デスクトップアプリ（`C:\Program Files\WindowsApps\Claude_*\app\claude.exe` と `--type=` の子プロセス）だけで 11 本あり、CLI 8 本と合わせて 19 本 → 毎回 `loadGuard: claudeCount` でスキップ。PR #1987（a3d44610, 2026-11-13 マージ）で `tools/lib/windows-process.mjs` の `isClaudeCodeCliProcess` / `countWindowsClaudeProcesses` に共通化して除外。

**Why:** kim が「またセッションが全部リモートコントロールが外れている」と報告（再発）。

**How to apply:**
- RC 全断の報告が来たら、まず `Get-CimInstance Win32_Process -Filter "Name='claude.exe'"` で CLI とデスクトップアプリを分けて数え、`reopen-lost-sessions.mjs --dry-run --since <切断前> --until <now>` で候補を見る。既定の期間は「OS 起動 ±15 分」なので、日中の切断は `--since/--until` を必ず指定する。
- 一時的に復旧させるには `$env:REOPEN_MAX_CLAUDE='60'` を付けて `--max <件数>` で実行（実績: 23 件中 17 件起動）。
- **残課題（2026-11-13 時点で Codex に依頼中）**: kim-PC は CLI だけで普段 30〜35 本あるので本数上限 10/12 では自動復旧が永久に止まる → 空きメモリ・CPU 基準へ変更。死んだ VS Code タブが残っていると `vscode://anthropic.claude-code/open?session=` は reveal() だけで起動しない（6 件で再現）→ 自作拡張に `reopen?session=` を追加。
- nightly-repo 本体の作業ツリーは毎時の同期で HEAD が origin/main に戻される。Codex の未コミット変更はすぐ消えるので、**専用 worktree で作業し、できた時点で即コミット**する（今回もコミット直後に巻き戻しが来た）。Codex のサンドボックスは `.git` が読み取り専用なので commit は監督が行う。

関連: [[rc-offline-after-nightly-reload]] [[feedback-rc-offline-rows-are-stale]] [[mobile-sessions-vscode-tabs]]
