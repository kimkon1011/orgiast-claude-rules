---
name: project-claude-priority-child-inheritance
description: claude.exe を BelowNormal にすると、そこから起動する gh/node/PowerShell も BelowNormal を継承し、CPU 100% 時に最大30倍遅くなる（gh 58秒 vs 通常優先度 1.8秒）
metadata:
  node_type: memory
  type: project
  originSessionId: 4f088b73-104f-48e1-abbd-03d4de16eb0c
  modified: 2026-11-20T07:06:47.907Z
---

2026-11-20 実測: OrgiastClaudePriorityGuard（PR #2034）で VS Code の claude.exe を BelowNormal にした副作用で、セッションから起動する子プロセス（Bash/PowerShell ツール経由の gh・node・git）も BelowNormal を継承する。CPU 100% のとき `gh repo view` は58秒（pr-land 内部の60秒タイムアウトに引っかかり ETIMEDOUT）、`cmd /c start /wait /b /normal gh ...` で通常優先度にすると1.8秒。

**Why:** 他アプリの応答性を守る対策が、セッション自身の作業（PR 作成・テスト・gh）を遅くし、タイムアウト失敗を起こす。
**How to apply:** pr-land や gh が ETIMEDOUT / TLS handshake timeout で失敗したら、まず優先度継承を疑う。回避は `Start-Process cmd.exe -ArgumentList '/c','start /wait /b /normal <コマンド> > <出力ファイル> 2>&1'`（コマンドは1行にまとめ、出力はファイルへ）。恒久策（未実装）: ガードを「待機中の claude だけ下げ、作業中のものは Normal のまま」にする、または pr-land/codex-do の子プロセスを Normal 起動にする。関連: [[feedback_classifier_coexistence_bash_rules]]
