---
count: 2
name: feedback-bash-tool-inline-node-swallows-backticks
description: "Bashツールの node -e \"...\" に日本語文面やバッククォート・$() を入れると bash が展開して中身が壊れる。文面の書き込みは必ず .mjs/.txt を Write して node <file> で実行する"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 869de642-7c08-43b5-afd1-f4179b553d91
  modified: 2026-10-15T00:36:32.887Z
---

Bash ツール（Git Bash）で `node -e "…"` のように**二重引用符で囲んだインラインJS**を渡すと、
シェルが先に展開するため**バッククォート（`` `…` ``）と `$( )` がコマンド置換**され、
ファイルに書き込まれる文面が壊れる。2026-10-15 実害: サマリーmdへの追記で
`Exception: … (CommandQueue:2081)` などが command substitution に食われ、
bash の構文エラーが混じったまま「summary appended」と出て**成功に見えた**（exit 0）。

**Why:** 壊れたのは書き込まれたファイルの中身で、コマンド自体は成功する。
そのため出力だけ見ると気づかない。日本語の文面・コード片・記号入りの文字列は
シェルを1層通した時点で失われる可能性がある。[[feedback_gas_command_queue]] 系の
「exit 0 は成功の証拠ではない」と同じ型。

**How to apply:**
- ファイルへ**文面を書く**ときは、必ず Write ツールで `*.mjs` を作り `node <file>` で走らせる
  （CLAUDE.md の「使い捨てスクリプトは scratchpad にファイル化して `node <file>`」はこれ）。
  インライン `-e` は**クォート・バッククォート・`$` を一切含まない短い式**に限る。
- `git commit -m @'…'@` は **PowerShell の記法**。Bash ツールでは素の文字列になり
  コミット件名の先頭に `@` が混入する（2026-10-15 実害）。長いコミットメッセージは
  Write でファイル化して `git commit -F <file>`。
- 書き込み後は**必ず読み戻して**期待した文字列が入っているか確認する（read-back）。

関連: [[feedback_green_tests_are_not_real_data_verification]] [[feedback_classifier_coexistence_bash_rules]]
