---
name: feedback-claude-code-hook-async-caveat
description: Claude Code hook の async:true は additionalContext と decision:block を黙って捨てる。注入したいなら sync 必須
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 29fae6e6-a439-4aed-98a9-acd2779d7887
---

`~/.claude/settings.json` の hook config で `"async": true` を付けると、Claude Code はその hook 完了を待たずに次に進む。結果:

- `UserPromptSubmit` で `hookSpecificOutput.additionalContext` を返しても **Claude に渡らず黙殺**
- `Stop` で `{ decision: "block", reason: "..." }` を返しても **Claude は既に停止していて無視**

ログには「hook 動いた、POST ok」と残るが、Claude には何も届いていないので debug 時に混乱する典型。

**Why**: 2026-05-26、Claude Mobile の mirror hook を `async: true` で登録していたら、スマホからの返信が「サーバ側では consume されている / mirror に system msg として記録されている」のに Claude 側には届かない状態が続いた。`async: false`（or 未指定）+ `timeout: 10`〜`60` 程度に変更で解消。

**How to apply**:
- **コンテキスト注入を期待する hook はすべて sync で書く**（UserPromptSubmit / Stop / SessionStart / Notification）
- async:true は「結果がどうでもよい fire-and-forget」専用（ログ収集、外部通知 POST 等）
- 設計時の判断:
  - その hook の出力を Claude が読む必要がある？ → sync
  - 副作用だけ起こしたい（Discord に投げる等）？ → async OK
- timeout は sync の場合 polling 系なら長め（30〜60s）、即時系なら 5〜10s
- settings.json 書き換え後は **Claude Code セッションを再起動** すべき（実体験では即反映されるケースもあったが保証はない）

関連: [[feedback-claude-settings-edit-authorized]] / [[project-claude-mobile]]
