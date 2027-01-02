---
name: feedback-vscode-autostart-traps
description: VSCode の自動起動を仕込むときの3つの罠 — 8.3短縮名で.code-workspace判定が壊れる / サンドボックス下のツール実行はGUI起動が黙って失敗する / Restricted Modeは自動タスクを無言で止める
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c78d1475-f7eb-4b4e-b86c-2e0ac01ad589
  modified: 2026-08-30T00:25:58.551Z
---

2026-08-30、ログオン時 VSCode 自動起動を作る過程で3つとも踏んだ。いずれも**エラーを出さずに「何も起きない」**ので、出力を見ているだけでは絶対に気付けない。

1. **8.3短縮名は `.code-workspace` を殺す。** 日本語パス（`CLAUDE.md配布`）を避けようと `.vbs` で短縮名 `C:\Users\uers\DOWNLO~1\CLAUDE~1.MD\ORGIAS~1.COD` を使ったら、拡張子が `.COD` に切り詰められ、VSCode がワークスペースと判定せず**ただのテキストファイルとして既存ウィンドウに開いた**。新規ウィンドウも folderOpen タスクも走らない。→ 日本語パスを渡す起動物は **`.lnk`（Unicodeネイティブ・コンソール点滅なし）**にする。`.vbs` は system ANSI 解釈なので日本語は化ける。

2. **サンドボックス下の Bash/PowerShell ツールからは GUI アプリが起動しない。** `Code.exe` は exit 1、`code.cmd` は **exit 0 を返すのにウィンドウが出ない**（＝成功と誤読する）。`dangerouslyDisableSandbox: true` にした瞬間に動いた。GUI 起動の検証は必ずサンドボックス外で行い、「exit 0 だから起動した」と判定しない。ウィンドウの実在は `Get-Process Code | ? MainWindowTitle` で見る。

3. **Restricted Mode は自動タスクを無言で止める。** 新規に作った `.code-workspace` は未信頼なので、`task.allowAutomaticTasks: "on"` を入れても folderOpen タスクが一切走らない。`state.vscdb` に `workspace.trustedFolders` キーが無ければ未信頼。これは**安全機構なので勝手に `security.workspace.trust.enabled: false` で潰さない**——user に `Manage` → `Trust` の1クリックを踏んでもらう（生涯1回、以後サブフォルダ含め再確認なし）。

判定はログではなく**プロセスの祖先**で行う: `claude.exe` の親が `pwsh.exe <- Code.exe` なら VSCode 内、`WindowsTerminal.exe` なら別物。

関連: [[project-vscode-autostart-workspace]] / [[feedback-distributed-tooling-silent-noop]] / [[feedback-japanese-argv-mangled-by-git-bash]] / [[feedback-no-coercive-distribution-design]]
