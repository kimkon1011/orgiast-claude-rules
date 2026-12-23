---
name: project-vscode-autostart-workspace
description: ログオン時に VSCode が統合ワークスペースを開く仕組み（2026-08-30 構築）。ターミナル自動起動の段は 2026-09-05 に撤去済みで、現在は拡張タブのみ
metadata: 
  node_type: memory
  type: project
  originSessionId: c78d1475-f7eb-4b4e-b86c-2e0ac01ad589
  modified: 2026-08-30T00:25:38.530Z
---

2026-08-30 構築。kim の操作ゼロで、ログオン → VSCode → claude `/session-start` まで自動で走る。Windows Terminal で claude を手打ちしていた運用を置き換えたもの。

チェーン（各段を実プロセスツリーで検証済み）:
1. `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Orgiast VSCode Workspace.lnk`
   → target `…\Microsoft VS Code\Code.exe` / args `"C:\Users\uers\Downloads\CLAUDE.md配布\orgiast.code-workspace"`
2. `C:\Users\uers\Downloads\CLAUDE.md配布\orgiast.code-workspace` = multi-root。CLAUDE.md配布 / orgiast-claude-rules / ブース制作アプリ / ~/.claude の4フォルダ
3. `CLAUDE.md配布\.vscode\tasks.json`  の folderOpen タスクは **2026-09-05 に kim 指示で撤去**（拡張機能のセッションと二重に走ってぶつかるため。退避先 `.vscode/tasks.json.bak-20260905-no-terminal-autolaunch`）。以後 VSCode 内の Claude は**拡張タブ1本だけ** → [[feedback-no-terminal-claude-in-vscode]]
4. VSCode user settings は `window.restoreWindows: "all"`（ログオン時に前回のワークスペースを復元）。2026-09-05 以降 `task.allowAutomaticTasks` は **"off"**、加えて `terminal.integrated.enablePersistentSessions: false` / `hideOnStartup: "always"` を user settings と `orgiast.code-workspace` の**両方**に設定（ワークスペース設定が優先されるため）

成功の判定基準は**プロセスの親**: `claude.exe` の祖先が `pwsh.exe <- Code.exe` なら VSCode 内。`WindowsTerminal.exe` 配下なら別物（手打ちの残骸）。

**orgiast-claude-rules は物理移動していない**。GitHub 配布リポで他PCが `~/Downloads/orgiast-claude-rules/...` の絶対パスを参照しており（nightly-batch.ps1・定期タスク・hooks）、動かすと全PCの自動化が壊れる。multi-root workspace で「見た目だけ統合」してある。

関連: [[feedback-vscode-autostart-traps]] / [[feedback-claude-settings-edit-authorized]] / [[project-auto-session-runner]]
