---
name: feedback-git-bash-no-powershell-herestring
description: "Bash ツールは Git Bash。PowerShell の here-string @'…'@ を書くとエラーにならず「@」が本文に混入する。複数行は bash heredoc（<<'EOF'）か --body-file - / -F - を使う。2026-09-22 実害"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b93a229a-6af5-4edb-aef1-c9346e9ae2dc
  modified: 2026-09-21T19:05:39.036Z
---

# Bash ツールに PowerShell の here-string を書かない（無言で壊れる）

**2026-09-22 実害**: `git -C <repo> commit -m @'…'@ -- <path>` を Bash ツールで実行。
エラーも警告も出ずコミットは成功したが、**メッセージ本文の1行目と最終行に `@` が混入**していた
（`git log -1 --format=%B` で発覚）。Bash ツールは Git Bash なので `@'` は「リテラル `@` + クォート開始」、
`'@` は「クォート終了 + リテラル `@`」と解釈される。PowerShell の here-string 構文は効かない。

**Why:** 成功したように見える（exit 0・コミット作成・push 通過）ので、`git log` を読むまで気づかない。
PR 本文・コミットメッセージは後から直すのが一番面倒な成果物で、レビュー相手にもそのまま見える。
CLAUDE.md の「性能を下げる節約は禁止」以前に、**雑な手打ちが成果物の品質を直接下げる**型の事故。

**How to apply:**
- 複数行のメッセージは bash heredoc を使う: `git commit --amend -F - <<'MSG' … MSG`
  または `gh pr create --body-file - <<'BODY' … BODY`（`-F -` / `--body-file -` は stdin 読み）。
- PowerShell 構文（`@'…'@` / `@"…"@` / バッククォート継続）を Bash ツールに書かない。
  PowerShell ツールを使うときだけ有効。
- コミット後に必ず `git log -1 --format=%B` で本文を read-back する（subject だけ見て安心しない）。
- 修正は `git commit --amend --allow-empty -F -`。lint-staged は staged 0 件で
  「Prevented an empty git commit!」で落ちるので `--allow-empty` が要る。

関連: [[feedback-classifier-coexistence-bash-rules]] [[feedback-execute-verify-before-done]]
