---
name: feedback-delegated-doc-must-paste-local-output
description: Codex に『実行結果を docs に貼れ』と委譲すると WSL 側の出力（/mnt/c・platform=linux）が貼られる。マージ前に監督が本機 win32 の実出力へ差し替える
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2c903d8b-1f66-4792-bf17-a749884576cb
  modified: 2026-09-19T17:37:11.395Z
  count: 2
---

Codex は WSL(Ubuntu) 側で動くため、指示に「実際に走らせた出力を貼ること」と書くと
**WSL から見た結果**を貼ってくる。2026-09-20 の P-0119 実測: docs の実行結果欄が
`/mnt/c/Program Files/Adobe` / `process.platform=linux` / `node v24.19.0` になっていた。
ユーザーが見るのは Windows 側なので、パスも platform も node 版も食い違う。

**How to apply:**
- 委譲プロンプトに実行結果の貼付を求めたら、**マージ前に監督が必ず本機で同じコマンドを打ち直し**、
  出力ブロックを本機の実出力（`C:\...` / `platform=win32` / 本機の node 版）に置換する。
- 目視ポイントは3つ: パス区切り（`/mnt/c` が無いか）・`process.platform`・node のバージョン。
- この差し替えをしないと「本機で検証済み」という記述が**嘘になる**（実機では走っていない版が載る）。
  静かに通ってしまう型なので、チェックリスト化して毎回やる。

関連: [[feedback_codex_wsl_git_readonly_commit]] [[feedback_generated_doc_tools_need_write_after_delegated_edit]] [[feedback_verify_in_session_before_parking_in_feedback_sheet]]
