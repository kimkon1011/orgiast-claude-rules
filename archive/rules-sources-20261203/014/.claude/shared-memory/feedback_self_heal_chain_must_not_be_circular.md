---
name: feedback-self-heal-chain-must-not-be-circular
description: 自己修復hookが自分自身を登録する仕組みだと、一番壊れたPCには永久に届かない。起点は「絶対に死なない経路」に置く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 47977a87-67e8-43b1-954e-1e1242d3a3c3
  modified: 2026-08-28T03:53:53.875Z
---

自己修復の連鎖は、**起点が自分自身に依存していないか**を必ず確認する。依存していると、一番直したいPCだけが永久に直らない。

2026-08-28 実例（orgiast-claude-rules の夜間コスト削減）:
- 旧 `install-orgiast.ps1` が hook を `powershell -NoProfile -File ...ps1` の形で登録しており、
  `-ExecutionPolicy Bypass` が無かった。ExecutionPolicy 既定のPCでは PowerShell hook が全部無音死。
- 修復役は `register-hooks.mjs`。それを起動するのは `hook-selfcheck.mjs`（node製なので生きている）。
- ところが **`hook-selfcheck.mjs` を登録するのが `register-hooks.mjs` 自身**だった。
  register-hooks が一度も走っていないPCには hook-selfcheck が無い → 起点が存在しない → 永久に自己修復不能。
- 「`.ps1` が `.mjs` へ移行されていない」ことが、register-hooks が一度も走っていない動かぬ証拠になった。

**Why:** 修復コードを書くと直った気になるが、それが届く経路は別問題。新規インストールでだけ直り、
既存の壊れたPCは放置される（[[feedback_test_upgrade_path_not_just_fresh_install]] と同じ型）。

**How to apply:**
- 自己修復の起点は「最初期から存在し、絶対に死なない経路」に置く。今回は最初期のインストーラから
  常に `node` で登録されてきた `claude-cost-reporter.mjs` を起点にした（node製＝実行ポリシー無関係）。
- 検証は「壊れた状態を再現した一時HOME」を作り、**起点だけを1回叩いて復旧するか**を実データで見る。
  今回は hook 3本 → 22本へ復旧することを確認した。テストが緑でも、この経路確認をやらないと意味がない
  （[[feedback_codex_tests_can_hide_broken_feature]]）。
- 関連: [[feedback_distributed_hooks_never_registered_on_windows]] [[feedback_powershell_jp_script_pitfalls]]

## 索引の要約
- 修復役を登録するのが修復役自身だと最も壊れたPCに永久に届かない。起点は死なない経路へ
