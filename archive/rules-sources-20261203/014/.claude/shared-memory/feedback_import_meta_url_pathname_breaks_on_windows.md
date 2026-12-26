---
name: feedback-import-meta-url-pathname-breaks-on-windows
description: "new URL(import.meta.url).pathname は Windows ネイティブ node で /C:/... を返す。path.dirname に渡すと C:\C:\... になって落ちる。WSL では通るのでテストをすり抜ける"
metadata:
  node_type: memory
  type: feedback
---

ESM で自ファイルの場所から相対パスを組むとき **`new URL(import.meta.url).pathname` を
`path.*` に渡してはいけない**。Windows ネイティブの node では先頭に `/` の付いた
`/C:/Users/...` が返り、`path.dirname(...)` → `path.join(...)` の結果が
**`C:\C:\Users\...`** という存在しないパスになる。

正しくは `import { fileURLToPath } from 'node:url'` の **`fileURLToPath(import.meta.url)`**。

**なぜ気付けないか（2026-08-30 実害）**: 実装を WSL 上の Codex に委譲すると、WSL では
`pathname` が `/mnt/c/...` になり**そのまま正しく動く**。Codex はテストも dry-run も緑で返してくる。
ところが同じスクリプトを **PowerShell（＝Windows ネイティブ node）から起動する夜間バッチ**に
配線した瞬間に毎晩落ちる。`memory-index-graph.mjs` で実際に発生し、レビュー時に
Windows ネイティブで1回叩いて初めて表面化した。

**How to apply:**
- ESM ツールで自ファイル基準のパスを作る箇所は `fileURLToPath` に統一する。
  main ガードも同様（このリポでは [[feedback_esm_main_guard_symlink]] の `is-entry.mjs` に寄せる）。
- **委譲した実装は「動く環境」ではなく「本番で起動される環境」で検証する**。
  WSL の Codex に書かせたものが PowerShell から起動されるなら、
  受け入れ検証は必ず Windows ネイティブ node で1回叩く。
  [[feedback_test_under_real_runtime_conditions]] / [[feedback_codex_tests_can_hide_broken_feature]]
- 実行環境が2つある（WSL / Windows）リポでは、この差で死ぬのは path だけではない。
  `.cmd` の spawn（[[feedback_node_cannot_execfile_cmd_on_windows]]）や
  改行コードも同じ「片方でだけ通る」型。

**Why:** 「テストが緑」は**そのテストを走らせた環境で緑**という意味しかない。
本番の起動経路と違う環境で緑にしても、欠陥は配線した日の夜まで隠れる。
