---
name: project_cursor_agent_fallback_hook_block
description: codex-do の代替 cursor-agent は内部 PreToolUse hook が PowerShell 構文を bash で評価して全ツール拒否になり、調査が空振りする（2026-11-20 実測）
metadata:
  node_type: memory
  type: project
  originSessionId: 1d61a7f9-6d08-43b6-af5b-308e3c1e41fd
  modified: 2026-11-20T12:53:58.111Z
---

2026-11-20 21:40、Codex 無人枠上限（9/8）で codex-do が cursor-agent へ代替したところ、cursor-agent 内で hook-dispatch.mjs の PreToolUse が bash 上で PowerShell 構文を評価して落ち、Read/Grep/Shell/Glob/Task が全拒否された。終了コード 0・台帳 status=ok だが中身は「探索不能」。さらに出力末尾に配布リポの既存の汚れ（415ファイル）の diff stat が出るが、cursor-agent の書き込みではない（-mmin -60 で変更ゼロを確認）。

**Why:** 代替レーンの成功判定を信じると、空振りの調査を完了扱いにしてしまう。
**How to apply:** cursor-agent 代替の結果は本文を読んで「探索不能」でないか確かめる。読み取りだけの調査は監督の Grep で済ませる方が早い。恒久修正（cursor-agent 実行時の hook シェル判定）は未実装。関連: [[project_hourly_session_tool_block]] [[project_codex_probe_false_inconclusive]]
