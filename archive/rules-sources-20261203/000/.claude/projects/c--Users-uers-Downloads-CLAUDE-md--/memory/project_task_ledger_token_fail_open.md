---
name: project_task_ledger_token_fail_open
description: task-ledger の TASK_SHEET_TOKEN is empty は設計通りのfail-open。原因は他PCへのtoken未配布(このPCのみ設定済み)
metadata: 
  node_type: memory
  type: project
  originSessionId: 254e853c-1583-4573-90bd-f2ef4d51820c
  modified: 2026-09-03T18:58:38.889Z
---

`tools/task-ledger.mjs` は `~/.claude/task-sheet.env` に `TASK_SHEET_TOKEN` が無いと明示的に例外を投げる
（`task-ledger.test.mjs` に「empty token fails explicitly without fetching」という専用テストあり＝意図的な仕様）。
呼び出し元 `tools/auto-session.mjs` は3箇所全てで try/catch し `console.warn(...既存処理は継続します...)` している
ため、**トークン未設定でも夜間runの他処理は止まらない＝設計通りのfail-open**。2026-09-04 の自動セッションで
実機検証済み（DESKTOP-2D0R4LI で `runTaskLedger({command:'list'})` を実行し、実データが返ることを確認）。

**Why:** 「fail-openは設計ミスか」という疑いが立ったが、コード・テスト・警告文言の3点が一致しており設計ミスではない。
真因は別で、`~/.claude/task-sheet.env` は PR #232（2026-09-03 14:28 JST 頃）でこのPC(DESKTOP-2D0R4LI)にのみ
ローカル設置され、fleet の他PCへ配布する仕組み（keyserve 登録等）がまだ無い。他PCの夜間runでは
`TASK_SHEET_TOKEN is empty` が今後も出続ける見込みだが、fail-openなので実害はなく「タスク台帳に載らないだけ」。

**How to apply:**
- 今後「他PCでもtask-ledgerが空振りする」報告が来たら、まずこの分岐(=既知・fail-open)を疑い、
  緊急扱いしない。
- 本格対応するなら `~/.claude/task-sheet.env` を keyserve 経由で fleet 配布する仕組みを追加する
  （未着手・次回セッション候補）。関連: [[project_ai_ops_target_model]]。
