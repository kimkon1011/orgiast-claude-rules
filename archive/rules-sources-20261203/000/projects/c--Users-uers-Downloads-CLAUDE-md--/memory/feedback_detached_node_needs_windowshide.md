---
name: detached-node-needs-windowshide
description: detached(コンソール無し)で起動した node から git 等の子プロセスを呼ぶ時は必ず windowsHide:true。無いと1回ごとにターミナル窓が開き PC がフリーズする(2026-09-07 実害)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 7e2bce50-f6ff-4af0-8120-c7561cf35bed
  modified: 2026-09-17T10:01:39.167Z
  count: 2
---

Windows で `spawn(..., { detached: true })` された node（＝コンソールを持たない親）が `execFileSync('git')` / `spawnSync(node)` を呼ぶと、**子プロセスごとに新しいコンソール＝既定ターミナル（Windows Terminal）の窓が1枚開く**。SessionStart hook の launcher（`~/.claude/hooks/*-launch.mjs`）は全部この形なので、そこから起動される tools は child_process の全呼び出しに `windowsHide: true` が必須。

**Why:** 2026-09-07 08:29、PR #286 で追加された `tools/hook-tree-selfheal.mjs`（windowsHide 無し）が hook 対象ファイル数×git 呼び出し回数ぶんの窓を3秒おきに開き、2セッション同時起動で 200 枚超 → kim の PC がフリーズした。窓の生成秒と git の起動秒が一致したことで確定。修正は PR #305（windowsHide + 多重起動ロック + 回帰テスト）。

**How to apply:**
- 新しい tools/*.mjs を hook の detached launcher から呼ぶ設計にしたら、`session-repo-sync.mjs` の `runGit` と同じく `windowsHide: true` を付ける。テストに「child_process 呼び出し数 == windowsHide 数」の回帰ガードを入れる（hook-tree-selfheal.test.mjs 参照）。
- 同じ症状（空のコンソール窓が積み重なる）が出たら、`Get-CimInstance Win32_Process` で OpenConsole `-Embedding` の CreationDate と git/node の CreationDate を秒単位で突き合わせると発生源が一発で分かる。応急処置は発生源 node → WindowsTerminal → OpenConsole の順に Stop-Process。
- 起動時の自動処理は多重起動しやすい（複数 Claude セッションが同時に SessionStart）ので、長く走る tool には pid ロックを入れる。
- 関連: [[hooks-must-not-block-sessionstart]] [[verify-before-done]]

**訂正・強化（2026-09-16 実測）**: 「全ての子に windowsHide を付けて回る」は**もぐら叩きで、1箇所でも漏れると窓が出る**。真因はもう一段深い。Windows では `detached: true` が `DETACHED_PROCESS` になり、MSDN 通り **`windowsHide`（`CREATE_NO_WINDOW`）は DETACHED_PROCESS と併用すると無視される**。つまり detached の子は「コンソールを**持たない**」状態になり、そこから起動されたコンソールアプリには Windows が新しいコンソールを割り当てる。
対して `detached` を付けず `windowsHide: true` だけにすると `CREATE_NO_WINDOW` になり「**隠しコンソールを持つ**」。隠しコンソールは子・孫に**継承される**ので、配下が windowsHide を付け忘れても窓は一切出ない。
実測: detached 親 → 孫起動で conhost **+1（窓が出る）** / 隠しコンソール親 → **+0**。
→ **背景起動の根を `process.platform === 'win32' ? { windowsHide: true } : { detached: true }` にする**（win32 では detached を使わない。Windows は親終了後も子が生き続けるので `unref()` だけで足りる）。実装は `tools/lib/background-spawn.mjs` / `~/.claude/hooks/lib/background-spawn.mjs`、回帰テストは `tools/no-visible-console-window.test.mjs`（無条件 detached と windowsHide 漏れの両方を検出）。PR #422 でマージ済み。

**窓の掃除は conhost を kill しても消えない（2026-09-14 実測）**: 孤児 conhost を44件 Stop-Process しても Windows Terminal の窓は46枚そのまま残った。**窓自体に WM_CLOSE を送る**（`SendMessageTimeout(hwnd, 0x0010, ...)`）必要がある。判定はタイトルが素の `Terminal`（＝実行中コマンド無し）。「conhost を消したから窓も消えた」と検証せずに報告して kim に指摘された。
