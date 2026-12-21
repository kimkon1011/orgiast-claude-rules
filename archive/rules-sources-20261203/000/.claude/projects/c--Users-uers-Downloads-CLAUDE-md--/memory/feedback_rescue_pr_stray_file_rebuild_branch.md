---
name: feedback_rescue_pr_stray_file_rebuild_branch
description: rescue/auto-session PR に一時ファイルが混入し CI 失敗した時は git rm せず main 起点で必要ファイルだけ載せ直して出し直す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0b57710a-1b34-44e9-b8e1-7ee701f387c6
  modified: 2026-11-21T07:40:44.094Z
---

rescue/auto-session-* ブランチの PR は作業ツリーの一時ファイル（例 `.pr-body.md`）ごとコミットされ、`distribution-coverage.test.mjs`（リポジトリ直下の全項目分類）で CI が落ちる。`git rm` は削除ゲート（組織指示12）で止まる。

**Why:** 2026-11-21 PR#2516 で実測。`git rm` が PreToolUse hook で拒否された。
**How to apply:** `git checkout -B <新ブランチ> origin/main` → `git checkout <PR head> -- <必要ファイル>` → commit → `pr-land.mjs` で出し直し、旧PRは「出し直し済み」でクローズ（削除なし）。事前に `git diff --stat origin/main <head> -- <files>` で main 側の後続変更が無いことを確認。`.gitignore` に `/.pr-body.md` `/pr-body*.md` を追加済み（PR#2523）。関連 [[feedback_branch_from_origin_main_when_delegating_pr]]
