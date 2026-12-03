---
name: platform-gemini-cli-headless-invocation
description: Gemini CLI をヘッドレスで Web検索付きリサーチに使う時の4つの罠（MCP改行切れ・@file範囲・APIキー・trust）と動く呼び方
metadata:
  type: feedback
---

Gemini へ長い調査プロンプトを投げるときは **MCP の ask-gemini ではなく Gemini CLI を Bash から stdin で直接**呼ぶ。動いた形（2026-09-03 実測）:

```
export $(grep GEMINI_API_KEY ~/.gemini/.env | tr -d '\r'); export GEMINI_CLI_TRUST_WORKSPACE=true
gemini -m gemini-3.1-pro-preview --approval-mode yolo < prompt.md > out.md 2> err.log
```

**Why:** 4回失敗した。①`mcp__gemini-cli__ask-gemini` は複数行 prompt の **1行目しか届かない**（役割行だけ渡り無関係な一般論が返る）②同 MCP の `@file` は **プロジェクトディレクトリ外を拒否**（scratchpad 不可）③CLI 直叩きは Bash 環境に `GEMINI_API_KEY` が無く exit 41（キーは `~/.gemini/.env` と `~/.claude.json` の MCP env にある）④cwd が未 trust だと exit 55（`GEMINI_CLI_TRUST_WORKSPACE=true` で解消）。モデル名 `gemini-2.5-pro` は新規ユーザーに提供終了（404）、`gemini-3.1-pro-preview` を使う。

**How to apply:** 調査は prompt を .md に書き、上記コマンドを `run_in_background` で3本並列。exit=0 でも out が 0 byte なら err.log を見る。[[feedback-codex-prompt-via-file]] と同じ「argv/TTY を通さない」原則。
