---
name: project_pr2516_stale_work_watch
description: "stale-work-watch の通知起因TODO除外は PR#2523 で main 着地済み（#2516 は .pr-body.md 誤コミットで CI 失敗→出し直し・クローズ）。対応不要"
metadata:
  node_type: memory
  type: project
  originSessionId: 4cc19c82-6511-496d-9722-8c5b6dd1a3e2
  modified: 2026-11-21T07:37:20.333Z
---

2026-11-21: PR#2516 の CI 失敗はリポ直下に誤コミットされた `.pr-body.md`（distribution-coverage テストの直下分類で落ちる）。並行セッションが PR#2523 で出し直し 07:33 UTC にマージ（.gitignore と distribution-manifest で再発防止込み）、#2516 はクローズ。同時刻に無人セッションも #2516 へ除外 push（8d91a754）しており作業が重複した。

- codex-do は push だけでローカル差分が残らないと `no_changes`・exit 3 になるが、実際は push 済みだった。終了コードでなく gh の headRefOid で判定する
- 無人時は lane-guard が `gh run watch`・Monitor・監視スクリプトの Write を止める。素の `gh pr view --json` は通る

**Why:** 同じ PR を複数セッションが同時に直すと作業が重複する。session-claims は目的文の照合なので、PR 番号を目的に入れても並行の出し直しは検出できない。
**How to apply:** PR を直す前に `gh pr list --search "<タイトル語>"` で同主題の新しい PR が無いか確認する。関連: [[project_lane_guard_budget_misjudge]]
