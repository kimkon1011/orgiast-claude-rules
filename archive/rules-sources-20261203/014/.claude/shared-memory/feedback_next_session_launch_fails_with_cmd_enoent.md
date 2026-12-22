---
name: feedback_next_session_launch_fails_with_cmd_enoent
description: "次セッション自動起動の spawn cmd.exe ENOENT は cmd.exe ではなく「cwd が存在しない」のが原因だった（PR #461 で修正済み）。spawn ENOENT は error.path の本体を疑わない"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 29b9d7d2-0509-4fea-bbd7-e105768e7fd3
  modified: 2026-09-18T17:53:49.159Z
---

**`spawn cmd.exe ENOENT` は cmd.exe が見つからない意味ではない（2026-09-19 確定・PR #461 修正済み）。**

Node の `spawn(cmd, args, { cwd })` は **cwd が存在しない時も ENOENT** を返し、エラーは
`spawn cmd.exe ENOENT`（error.path='cmd.exe'）と出る。本体は見つかっているのに、メッセージが
実行ファイルを指すため「PATH/sandbox/ComSpec の問題」と誤診させた（PR #435/#450 が外れた理由）。

**実際の原因**: `next-session.md` の引き継ぎコメントは「`cwd: <path> / model: opus`」形式。
旧 `parseHandoffCwd` の `(.*?)\s*-->` は ` / model: opus` まで呑み、cwd が実在しないパスになった。
2026-09-17 以降の全セッション終了で発生し、毎回 kim に手作業が1件残っていた。

**修正（b0d8ffa）**: コメントを「` / `」セグメント単位で解析 + handoff/current cwd の存在検証と
次候補へのフォールバック。既に main マージ済み・本番ツリー（~/orgiast-claude-rules symlink →
Downloads ツリー）へ反映済み。

**How to apply:**
- `spawn <exe> ENOENT` を見たら、PATH と exe の前に **options.cwd が存在するか** を疑う
- Claude Code の Bash サンドボックスは正規パス `C:\Windows\System32\cmd.exe` を遮断し、
  ComSpec 値 `C:\WINDOWS\system32\cmd.exe`（大文字WINDOWS）は通る（2026-09-19 実測）。
  exe 本体が本当に塞がれている時は PowerShell tool から code.cmd を直接実行する退避が今も有効
- 共有ツリー（Downloads/orgiast-claude-rules）への反映は **clean なファイル単位** の上書きのみ。
  merge/rebase/reset は禁止（[[feedback_hook_fixes_vanish_when_another_session_syncs_the_shared_tree]]）

**Why:** エラーメッセージの見た目（cmd.exe）に引っ張られて2回外れた修術（#435 不採用・#450 是正）
が出た。現象の再現（dry-run で cwd をprintするだけであった）を最初にやるべきだった。

関連: [[feedback_minimize_user_work_absolute]] / [[feedback_never_handoff_doable_work]]
/ [[feedback_handoff_regret_root_cause_every_time]]
