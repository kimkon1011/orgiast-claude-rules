---
name: feedback-hourly-check-auto-progress-ledger-before-claiming
description: 毎時の無人起動は、目的を選ぶ前に auto-progress-ledger で同じ目的の scheduled を grep する（next-session.md は古いことがある）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0b4b15bc-1ee1-4043-873d-eb06bc45d1d9
  modified: 2026-11-17T13:55:26.053Z
---

next-session.md の残TODOは古いことがあり、session-claims も通過してしまう。2026-11-17 22:55 の毎時起動では、項目1「Reブース料金表」を選んだが、実際にはセッション 8b023e1b が v4 を作って検証まで済ませており、v5 を 11/18 0:05 に Codex で実行する予約が `~/.claude/auto-progress-ledger.jsonl` に status=scheduled で入っていた。

**Why:** 二重に着手すると Codex の枠を無駄にし、Sheet への書き込みが競合する。無人セッションでは Sheets MCP の読み戻しも next-session.md の編集も権限で拒否されるため、ずれを直せない。

**How to apply:** 目的を決めたら着手前に `grep "<キーワード>" ~/.claude/auto-progress-ledger.jsonl | tail -3` で確認する。status=scheduled か kim の返答待ちなら着手せず、次の候補へ移るか、そのまま閉じる。関連: [[project-codex-do-lane-codex-ignored-when-budget-out]]

## 索引の要約
- next-session は古い・料金表は 8b023e1b が 0:05 予約済み（2026-11-17）
