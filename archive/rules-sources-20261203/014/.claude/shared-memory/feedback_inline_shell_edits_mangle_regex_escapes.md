---
name: feedback-inline-shell-edits-mangle-regex-escapes
description: node -e / python - をシェル経由で使ってファイルを編集すると正規表現のエスケープが壊れる。パッチはスクリプトファイルに書いて実行する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c1ff9619-63c2-4394-a479-cd1e981ff642
  modified: 2026-08-19T12:28:09.809Z
---

`node -e "..."` / `python - <<'PY'` をシェル越しに使って**正規表現を含むコードを書き込む**と、
エスケープが多重に解釈されて静かに壊れる。2026-08-19 に同一セッションで**5回**やり直した。

実際に起きた化け方:
- `\s+` → `s+`（空白ではなく**文字 s** を対象にする正規表現になる。動くが結果が違う）
- `\b` → **U+0008 の制御文字**（`JSON.stringify` で見ると `\b` に見えるので気付きにくい）
- `\.json$` → `.json$`（`.` が任意1文字になる）
- Bash tool 側も制御文字を含むコマンドを拒否するため、直そうとして更に詰まる

厄介なのは **構文エラーにならず通ってしまう**こと。テストが「Cannot convert undefined or null to object」
のような無関係な例外で落ち、原因がエスケープだと分かるまで時間を食う。

**How to apply:**
- 正規表現・バックスラッシュ・テンプレートリテラルを含む編集は、**Write tool でパッチ用 `.mjs` を作ってから
  `node <file>` で実行**する。インラインの `-e` / heredoc でやらない。
- パッチスクリプト内の置換文字列は `String.raw` を使う（`String.raw\`\\bconst\\s+\``）。
- 置換は「見つからなければ即 exit 1」にする（黙って0件置換して"成功"に見えるのが最悪）。
- 書き込んだ後は `JSON.stringify(line)` で**実バイトを目視確認**する。見た目では判断しない。
- 1件見つかったら**面で一括監査**する（制御文字の残存 + `/[^\\]s\+/` のような素の文字クラスを全対象ファイルで検査）。
  実際に監査スクリプトを書いたら他ファイルへの混入は無かったが、確認するまで分からなかった。
- そもそも既存の正しい行があるなら**それをコピーする**（手で書き直すと壊す）。ただしコピー元の
  絞り込み条件を間違えると無関係な行まで置換して被害が広がる（これも実際にやった）。

**関連:** [[feedback_powershell_jp_script_pitfalls]]（PowerShell 側の UTF-8/BOM 問題）、
[[feedback_test_under_real_runtime_conditions]]（初回失敗は面で一括監査）
