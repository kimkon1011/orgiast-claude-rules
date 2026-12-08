---
name: feedback-no-terminal-claude-in-vscode
description: VSCode 内で claude を統合ターミナルから起動しない — 拡張機能(Claude Code タブ)のセッションと二重に走って作業がぶつかる。folderOpen タスクは 2026-09-05 に kim 指示で撤去済み
metadata:
  node_type: memory
  type: feedback
  modified: 2026-09-05
---

2026-09-05 kim 指示:「VSCode のターミナルが立ち上がっていて、VSCode の Claude Code のセッションと作業がかぶっている。ターミナルも立ち上がらないようにしてほしい。あくまで VSCode の Claude Code のセッションで行ってほしい」。

**Why**: 2026-08-30 に作った `CLAUDE.md配布/.vscode/tasks.json` の `runOn: folderOpen` タスクが、フォルダを開くたび統合ターミナルで `claude "/session-start"` を起動していた。拡張機能側でも `/session-start` が走るので**同じ引き継ぎ票を2つのセッションが同時に拾う**。[[feedback-claim-the-objective-before-working]] と同じ事故の温床で、2026-08-30 に「ターミナル経路は既定にしない」と決めた判断（[[feedback-next-session-launch-vscode-only]]）が tasks.json 側だけ取り残されていた。

**How to apply**: VSCode 内で Claude を動かす経路は**拡張機能のタブ1本だけ**。ターミナルから `claude` を自動起動する仕掛け（folderOpen タスク / startup スクリプト / wt.exe 経路）を新設しない。自動起動が要るなら `next-session-launch.mjs --target vscode`（拡張タブを開く）を使う。撤去時に入れた設定は3つセットで、**ユーザー設定とワークスペース設定の両方**に書く（ワークスペース設定が優先されるため片方だけだと再発する）:
`task.allowAutomaticTasks: "off"` / `terminal.integrated.enablePersistentSessions: false` / `terminal.integrated.hideOnStartup: "always"`。

関連: [[project-vscode-autostart-workspace]] / [[feedback-vscode-autostart-traps]] / [[feedback-next-session-launch-vscode-only]]
