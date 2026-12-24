---
name: feedback-autolaunch-next-session
description: 次の対話セッションを VSCode の中に自動起動する方法（拡張の URI ハンドラ）と、途中で必ず踏む罠（Code.exe 直叩き不可/code.cmd cwd で拡張ホスト再起動/CLAUDE* env継承/wt.exe の existsSync EACCES/CLI 初回オンボーディングと trust）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 835ae155-ae86-438a-ae94-e0841aaf8f55
  modified: 2026-08-30T00:21:10.250Z
---

`/session-close` の後に次のセッションを自動で立ち上げる仕組みは `tools/next-session-launch.mjs`（`close-session.mjs` が退避後に呼ぶ / 2026-08-28 実装, 2026-08-30 に VSCode 経路へ変更・main マージ済み）。作り直す前にこれを読む。

**Why:** kim の最上位ルールは「user の手作業を極限まで減らす」。「新しいセッションを開いて `/session-start` と打つ」を機械化した。

**既定はターミナル経路**（2026-08-30 に kim 了承のうえ確定・end-to-end 検証済み）。kim は当初「VSCode の中に開くこと」を要求したが、**VSCode 内で自動送信するのは拡張の仕様上不可能**だと実測で判明したため、手数ゼロを優先してターミナルに倒した。詳細: [[feedback_vscode_uri_prompt_is_not_submitted]]

**How to apply:**
- **VSCode 内に新セッションを開く正解は拡張の URI ハンドラ**。`vscode://Anthropic.claude-code/open?prompt=<encodeURIComponent>` に `session` を付けなければ**新規会話のタブ**が開く。ただし **prompt は送信されない**（2026-08-30 に拡張 2.1.251 の実体を追って確定。旧記述「そのまま送信される」は誤りだった）。詳細と、外部から自動送信できない理由は [[feedback_vscode_uri_prompt_is_not_submitted]]。VSCode コマンド(`claude-vscode.newConversation` 等)は拡張ホスト内からしか呼べず、`code` CLI にコマンド実行フラグも無い。URI だけが外部からの入口。
- **URI は `bin/code.cmd --open-url` で撃つ**。`Code.exe --open-url` を直接叩くと `bad option` で落ちる（コンソールから起動すると CLI パスに入る）。Windows の node は `.cmd` を execFile できないので `cmd.exe /c` を挟む。
- **`code.cmd <cwd>` を先に走らせてはいけない**。そのフォルダを開いている**既存ウィンドウが再読み込みされ拡張ホストが再起動**し、走っていたセッションが state_sync からやり直しになる（2026-08-30 実測）。別フォルダを開く必要がある時だけ `-n`(新規ウィンドウ)で。新タブの cwd は「いま開いているウィンドウのワークスペース」。
- **URI 配送は VSCode 側の状態で詰まることがある**。`vscode://file/...` すら無視される状態になったら拡張ではなく VSCode インスタンス側の問題（確認ダイアログの放置や URI キューの詰まり）。ウィンドウ再読み込み/VSCode 再起動で戻る。切り分けは「file URI が効くか」で1回で付く。
- **ターミナル経路（フォールバック）の罠**: 親の `CLAUDE*` env を落とす（`CLAUDE_CODE_SESSION_ID`/`CLAUDECODE`/`CLAUDE_CODE_MESSAGING_SOCKET` を継承すると新セッションが今のセッションの子になる）。`wt.exe` は WindowsApps の実行エイリアスで `existsSync`/`statSync` が **EACCES** を投げるので親ディレクトリの `readdir` で検出する。CLI 初回起動はテーマ選択（`~/.claude.json` の `hasCompletedOnboarding: true` で消える。settings.json の `theme` では消えない）と **trust ダイアログ**（**セキュリティの同意ゲートなので Claude が代わりに押してはいけない**）で止まる。
- 無人実行では起動しない: `CLAUDE_HEADLESS` / `CI`（夜間 auto-session は `CLAUDE_HEADLESS=1`）。120秒デバウンス・`--no-launch`・`next-session-launch.json` の `enabled:false` もある。
- 起動先 cwd は `~/.claude/next-session.md` の `cwd:` コメントから取るので、**`/session-close` は引き継ぎファイルを書いてから** close-session を呼ぶ順序が必須。

関連: [[feedback_vscode_hidden_session_restore]] [[feedback_split_sessions_per_task]] [[feedback_node_cannot_execfile_cmd_on_windows]]
