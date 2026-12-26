---
count: 2
name: feedback_actions_powershell_run_blocks_ascii_only
description: GitHub Actions の shell:powershell(5.1) の run ブロックに日本語を書くと BOM 無し一時 .ps1 で CP932 誤読→構文エラー。CI の PowerShell は ASCII のみ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-09-06T14:56:47.023Z
---

GitHub Actions で `shell: powershell`（Windows PowerShell 5.1）を使うと、`run:` の中身は
**BOM 無しの一時 .ps1** に書き出されて実行される。そこに日本語リテラルがあると PS5.1 が
CP932 と誤読し、`Unexpected token 'ã‚»ãƒƒãƒˆ...'` の構文エラーで**19秒で落ちる**
（2026-09-06 clean-install.yml 初回実行で実測）。

**Why:** リポジトリ内の .ps1 は BOM 付きで守れるが（[[feedback_ps1_japanese_needs_bom]]）、
Actions が生成する一時ファイルの BOM は制御できない。つまり「BOM を付ける」対策が届かない場所。
ここに日本語を書く面積はゼロにするしか安全にならない。再設計で「bootstrap は ASCII のみ」と
した根拠そのもの。

**How to apply:**
- CI の PowerShell `run:` ブロック（非コメント行）は **ASCII のみ**。判定文字列も ASCII
- 日本語を出すスクリプト側に **ASCII の完了マーカー**を併記させ、CI はそれを照合する
  （例: `[ORGIAST-INSTALL-COMPLETE mode=noninteractive]`）
- 部分一致で足りるなら日本語部分を落とす（`'[NG ] Claude Code 導入'` → `'[NG ] Claude Code'`）
- 検査は `grep -P` でなく node 等ロケール非依存で行う（git-bash の grep -P はロケール警告を出して
  結果が信用できない。実測で警告付き「0件」が出た）

関連: [[project_distribution_redesign]] [[feedback_ps1_japanese_needs_bom]]
