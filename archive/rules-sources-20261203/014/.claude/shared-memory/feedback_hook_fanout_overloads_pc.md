---
name: feedback_hook_fanout_overloads_pc
description: hook を個別登録で増やすと1ツール呼出しで node 約40プロセス→並行セッションで taskkill 嵐になりPCが2分遅延する。hook はイベント単位ディスパッチャ1本に集約する
metadata:
  node_type: memory
  type: feedback
  originSessionId: ed6eb629-d569-4bf8-b01f-059b584661cf
  modified: 2026-11-06T08:55:58.323Z
---

hook を settings.json に個別登録で足し続けてはいけない。1イベント=1ディスパッチャ（in-process 実行）に集約する。

**Why:** 2026-11-04 kim-PC が「操作に2分遅れる」状態になった。実測: PreToolUse 29本・UserPromptSubmit 30本・SessionStart 36本・Stop 15本。Bash 1回で約22本がマッチし、gate-hook-runner.mjs がゲートごとに node を二重起動するため node 約40個＋conhost。並行セッション5本＋サブエージェントで掛け算→ hook が 5〜15秒 timeout → Claude Code が `taskkill /PID x /T /F` を発行 → taskkill /T が全800プロセスを走査してさらに重くなる正帰還。taskkill 148個・conhost 254個が滞留、CPU 55〜93%、`hook_cancelled` は 15時台だけで1,562回（7日で3.2万回）。hook-budget-check は SessionStart しか見ておらず検知できなかった。

**How to apply:**
- PCが重い相談は最初に `Get-Process | Group-Object Name` で taskkill/conhost/node の個数を見る。セッションログの `"type":"hook_cancelled"` 件数/時が負荷の直接指標
- 重い時の Get-CimInstance Win32_Process 全件・`.Parent` 走査は数分かかり取り消される。PID 指定か Get-Process で絞る
- 新しい hook を足すときは個別登録せずディスパッチャのマニフェストへ（対策ブランチ `fix/hook-fanout-dispatcher`、2026-11-04 Codex 実装）
- 即効の応急処置（実測で効いた順）: ①Claude系(claude/node/pwsh/bash/taskkill/conhost)の PriorityClass を Idle に（子は継承）②重い最中に Codex(WSL) を走らせない。vmmemWSL は保護プロセスで優先度を下げられず CPU 27% を食い、wsl コマンド自体も応答しなくなる。他に wsl.exe 利用者がいないことを Win32_Process(Name='wsl.exe') で確かめてから `wsl --shutdown`（CPU 89%→35%）。重い実装は深夜の単発タスクに回す
- 未完了（2026-11-04 再起動前時点）: ①worktree `%TEMP%\claude\c--Users-uers-Downloads-CLAUDE-md--\ed6eb629-...\scratchpad\launchguard`（branch fix/next-session-launch-load-guard）に next-session-launch の過負荷ガード（claude.exe≥12で自動タブ起動をスキップ）を実装済み・テスト追加とPR未了 ②hookfix worktree は 11/5 02:00 のタスク claude-hookfix-codex-once で Codex 実装→要レビュー・PR・converge。next-session.md は autopilot に上書きされるのでここに残す
- 自動起動の `vscode://Anthropic.claude-code/open` タブが VSCode 過負荷時に「Another instance of Code is running but not responding」を出す。WSL 再起動時の「RemoteApp のセキュリティ警告（パス dummy-entry）」は WSLg(msrdc.exe) 由来で、msrdc を止めれば消える
- 2026-11-05 再発（文字入力2〜3秒遅延・CPU100%）: 再起動後に VSCode の Claude Code タブが34本まで増え、claude.exe は待機中でも1本0.4〜0.7コア、作業中は約1コアを使っていた。うち11本は transcript が無い空タブ（自動起動されたまま未送信）。`~/.claude/sessions/<pid>.json` の sessionId → projects/*/<id>.jsonl の mtime で放置時間を出し、空タブ→放置30分以上の順に止めると安全（会話は保存済みで再開可）。claude.exe の内訳は親 PID で分ける（親が Code.exe=VSCode セッション、親が Claude.exe/explorer=デスクトップアプリで CPU ほぼ0）。Pylance(server.bundle.js) も1.2コア使っていた
- 2026-11-05 PR #1568 マージ（ディスパッチャ化）。kim-PC は converge の hook 登録が「clean な main checkout が無い」で NG（nightly-repo に別セッションの未追跡 `.task-evidence/`）→ `ORGIAST_REPO=<nightly-repo>` 指定の register-hooks で切替済み。切替後の実測: PreToolUse が 22本で 12〜15秒/回・順番待ちで timedOut（ゲート取りこぼし）の退行 → branch fix/hook-dispatch-latency で修正中（Worker 使い回し・critical は待ち時間で落とさない・p50≤1.5s 目標）。走行中セッションは開始時の hook 設定のままなので、効果確認は新しいセッションで行う
- 2026-11-06 PR #1610 マージ・kim-PC 反映。実機ベンチ（24 hook×20回）p50 0.63s / p95 1.44s・Worker 4・node 1・timeout 0。PR が CI 起動しない（`no checks reported`・mergeable UNKNOWN）ときは main との衝突を疑い、最新 main に rebase して確かめる（close/reopen では直らなかった）。重さの主因は「開いているタブ（claude.exe）」で、左の履歴一覧（2,442件）はCPU 0.3コア程度。kim が同じ「進捗どう？」を10セッションに送ると全部が同時に原因調査を始めて負荷ピークになる＝進捗の自動配送が負荷対策にもなる
- 関連: [[feedback_windows_commit_limit_kills_claude]] [[feedback_sessionstart_hook_budget_breaks_vscode_init]]
