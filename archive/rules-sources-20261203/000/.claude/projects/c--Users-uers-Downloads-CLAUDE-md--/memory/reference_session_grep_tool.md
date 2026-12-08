---
name: reference_session_grep_tool
description: 過去セッションを本文で横断検索するのは /find-session（~/.claude/tools/session-grep.mjs）。Search session はタイトル依存で使えない
metadata: 
  node_type: memory
  type: reference
  originSessionId: 4b45565b-fec3-464f-9371-66b4d020b93d
  modified: 2026-09-24T11:59:40.323Z
---

過去の全セッションを「会話の中身」で検索するときは `/find-session <キーワード>`（実体 `~/.claude/tools/session-grep.mjs`）を使う。Claude Code 内蔵の Search session はセッションタイトル（自動で変わる）にしか当たらず、kim が探せずに困った（2026-09-24）。

- 対象: `~/.claude/projects/**/*.jsonl` = 本体セッション 265 + サブエージェントログ 2018（サブは親セッションに合算して表示）。3.0GB を約5秒でスキャン。
- 複数語は AND、`--or` で OR。`--days N` `--project <名前の一部>` `--user`（kim 発言のみ）`--limit N` `--hits N` `--no-sub` `--json`。
- 出力に `claude --resume <id>` と [session-view.mjs](C:/Users/uers/.claude/tools/session-view.mjs) の本文表示コマンドが付く。
- 関連: [[feedback_split_sessions_per_task]]（1セッション1目的で数が増えるため横断検索が前提装備）
