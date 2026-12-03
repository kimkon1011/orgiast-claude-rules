ルールの正本は https://github.com/kimkon1011/orgiast-claude-rules の RULES-MASTER.md です。
本文の追加・修正は正本だけに書き、各所の指示ファイルは正本を読む案内だけにします。

---
count: 2
name: feedback-codex-do-no-help-flag-launches-codex
description: "codex-do.mjs に --help は無く、--help 単独で渡すと「--help」を指示文として Codex を本起動する。--kind investigate はコマンド実行なしの Gemini テキスト生成に回る。無人枠上限(unattended_budget)は PR #889 以降は自動で代替バックエンドへ回る"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 777d6067-9bce-4709-8edf-d4dbb60cf4d0
  modified: 2026-10-18T20:00:45.310Z
---

`tools/codex-do.mjs --help` は使い方を表示せず、文字列 "--help" を指示として Codex を起動する（2026-10-19 実測: 隔離 worktree で notify-管理者.mjs に --help 実装まで行い約18k tok 消費。本体ツリーは無傷）。また `--kind investigate` は llm-ask の Gemini テキスト生成に回り、ログ読み・コマンド実行を伴う調査は空出力で終わる。

**How to apply:** 引数仕様は `grep -n "使い方" tools/codex-do.mjs` で読む。コマンド実行が要る調査・再実行は `--kind verify`（または既定の implement）で出す。`--origin unattended` で無人枠が 8/8 のとき、PR #889（2026-10-19）以前は exit 75 で止まっていたが、以降は codex_cooldown と同様に cheap-code:deepseek 等へ自動フォールバックする（`--no-fallback` 指定時のみ従来どおり 75）。手で `tools/cheap-code.mjs --provider deepseek --prompt-file ... --cwd ...` を呼ぶ必要はない。関連: [[feedback-notify-管理者-sends-argv-verbatim]]
