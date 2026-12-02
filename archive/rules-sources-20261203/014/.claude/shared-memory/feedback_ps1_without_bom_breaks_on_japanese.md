---
name: feedback-ps1-without-bom-breaks-on-japanese
description: BOM無しの .ps1 に生の日本語を書くと PowerShell 5.1 が Shift-JIS 解釈して構文が壊れる。しかも配列要素が無言で消える形で壊れる
metadata:
  type: feedback
---

**BOM の無い `.ps1` に生の日本語を書いてはいけない。壊れ方が「無言で要素が消える」なので気付けない。**

PowerShell 5.1 は BOM の無いファイルを ANSI（日本語環境では Shift-JIS）として読む。
UTF-8 の日本語バイト列が誤解釈され、引用符や括弧の対応が崩れて構文エラーになる。

2026-09-05 実測（`tools/register-nightly-tools.ps1`）: 配列リテラルの内側に日本語コメント1行を足したら、
**配列の先頭要素が無言で消えた**（エラーも警告も出ず、処理件数が5→4になっただけ）。
コメントを配列の外へ動かしたら今度は `Unexpected token ')'` で落ちた。
どちらも原因は同じで、日本語コメントの誤デコードだった。**先に出た症状はエラーですらなかった**のが厄介。

**How to apply:**
- `.ps1` に日本語を入れる必要があるなら **UTF-8 BOM を付ける**（このリポには
  `register-rule-compliance-task.ps1 に UTF-8 BOM を付与` という修正コミットが実在する）。
- BOM を付けない設計なら**ファイル全体を ASCII に保つ**。日本語の出力は
  `J '\uXXXX'` のようなエスケープ経由にする（Codex が生成した上記ファイルはこの方式だった。
  既存ファイルに手を入れるときは**その方式に合わせる**こと）。
- 既存 `.ps1` を編集する前に **BOM の有無を確認する**
  （先頭3バイトが `EF BB BF` かどうか。`[System.IO.File]::ReadAllBytes(path)[0..2]`）。
- `.ps1` を直したら**必ず実行して件数まで確認する**。構文エラーにならず一部が消える壊れ方をするので、
  「エラーが出ないから通った」は根拠にならない。[[feedback_green_tests_are_not_real_data_verification]]

関連: [[feedback_scheduled_task_multi_action_piggyback]]
