---
name: platform_powershell_tool_drops_native_stdout
description: PowerShell tool は node などネイティブ exe の stdout を落とすことがある。テスト結果の pass 件数はファイルへリダイレクトして読む
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4ca142dc-83d8-42b0-8f66-ce8bf4bd946f
  modified: 2026-10-01T04:32:46.315Z
---

PowerShell tool 経由で `node --test ...` を走らせると、**ネイティブ exe の stdout が返ってこない**ことがある（2026-09-24 実測）。`| Select-String` も `$o = node ... | Out-String` で変数に捕まえてからの出力も空で、PowerShell 文字列リテラル（`"EXIT=$LASTEXITCODE"`）だけが返った。exit code は正しく取れるので「exit 0 だが件数が読めない」という形で出る。

**Why:** exit 0 だけ見て「17 pass」と書くと、実際には 0 件実行でも同じ見え方になる（[[feedback_exit0_is_not_success]] 系の沈黙 failure）。pass 件数は実物で読む必要がある。

**How to apply:** 件数・本文が要るときは**ファイルへリダイレクトしてから読む**。
`node --test <abs path> > <scratchpad>/t.log 2>&1; echo "EXIT=$?"; tail -20 <scratchpad>/t.log`（Bash tool）。
Bash tool が PATH 空で死ぬセッションでは逆に PowerShell へ寄せる（[[platform_bash_tool_empty_path_fallback_powershell]]）ので、**2経路を持っておき、片方が無言なら即もう片方へ**切り替える。1回で見切ること。
