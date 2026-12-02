---
name: feedback-mobile-sessions-are-vscode-tabs
description: 「スマホ用セッション」= スマホ(Remote Control)から新規相談を始めるための待機セッション。VSCode の Claude Code 拡張タブとして開く（ターミナル/--bg は不可）。remoteControlAtStartup は既に true
metadata: 
  node_type: memory
  type: feedback
  modified: 2026-09-09T21:05:20.818Z
  originSessionId: 35f2b631-ddf4-4f1c-a3ff-036c13acada8
---

kim が「スマホ用セッション」と言ったら、**VSCode の Claude Code 拡張タブ**を空のまま複数（既定 3）開いておくこと。`claude --bg`（ヘッドレス）や Windows Terminal / 統合ターミナルの `claude --remote-control` は **不可**（2026-09-10 kim:「ターミナルはダメよ？VSCODEね」。PC 側でも VSCode で会話が見えることが要件）。

**Why:** スマホの Claude Code アプリ（Remote Control）からこの PC のセッションに話しかけて新しい相談を始め、PC に戻ったとき VSCode 上でそのまま続きを見たい。ターミナル経路は拡張タブのセッションと作業がぶつかる前例あり（[[feedback-no-terminal-claude-in-vscode]]）。

**How to apply:**
- `~/.claude/settings.json` に `"remoteControlAtStartup": true` が既に入っている（2026-09-10 確認）→ 拡張タブは**開くだけでスマホから見える**。`/remote-control` を打たせない。
- タブを外部から開く唯一の入口は URI: `code.cmd --open-url vscode://Anthropic.claude-code/open`（prompt は送信されない [[feedback-vscode-uri-prompt-is-not-submitted]]）。cwd は「いま開いているウィンドウのワークスペース」。
- タブの改名・自動補充は自社拡張 `orgiast.next-session` の `/mobile` ルート + `tools/mobile-sessions.mjs`（2026-09-10 に Codex へ委譲、branch `feat/mobile-sessions`）。公式拡張のコマンドは `claude-vscode.newConversation` / `claude-vscode.renameSessionTab`。
- `claude agents --json` は VSCode 拡張のセッションも `kind: interactive` で載せるが、外部 wt.exe から起こした CLI セッションは載らない（登録経路が別）。タブ起動の検証はこの件数差分で行える。
- 「毎回」= VSCode 起動時に足りない分だけ補充する設計（reload で増殖させない）。
