---
name: project-cursor-agent-lane-hook-broken-false-ok
description: codex-do の cursor-agent レーンは PreToolUse hook 不具合で全ツール拒否でも status=ok を返す（2026-11-26）
metadata:
  node_type: memory
  type: project
  originSessionId: e9536b01-ffc4-4606-9788-2b71d1e638bb
  modified: 2026-11-26T12:50:16.409Z
---

2026-11-26 21:40 頃、codex-do が cheap-first で cursor-agent レーンを選んだ。cursor-agent 側の PreToolUse hook が PowerShell 断片を bash で eval して syntax error になり、Read / Write / Shell / Task がすべて拒否された。それでも codex-do は「代替 AI が成功したため Codex は起動しません」「台帳 status=ok / 変更ファイル 0 件」と判定し、成功扱いにした。

**Why:** 検証・ファイル修復の委譲が2回続けて空振りした。成功表示を信じると、未実施の作業を完了と誤って報告してしまう。
**How to apply:** codex-do の結果は、出力ファイル（結果 txt など）が実在するかを Read で読み戻して判定する。「executor=fallback:cursor-agent」で変更ファイルが0件なら失敗とみなし、Codex 本体のレーンで再実行する。[[project-codex-do-fallback-unrelated-output-and-pr-merge-worktree-error]] と同型。
