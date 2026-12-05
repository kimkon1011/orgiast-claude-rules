---
name: feedback-codex-wsl-corrupts-windows-native-modules
description: WSL2版Codexが/mnt/c上の同じnode_modulesでnpm/buildを実行すると、Tailwind v4のlightningcss等のネイティブバイナリがLinux版に化けてWindows側npm run buildが壊れる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 5dbea493-1278-484c-a7d6-c0c19e7116dd
  modified: 2026-08-05T12:07:12.171Z
---

[[feedback-codex-windows-sandbox-bug-use-wsl]]でCodex実装はWSL2 Ubuntu経由に統一したが、副作用が一つある。

**症状**: WSL側のCodexが`--cd`で`/mnt/c/...`上のプロジェクトを操作し、自身で`npm run build`等を実行(または依存解決)すると、Tailwind CSS v4が使う`lightningcss`のようなプラットフォーム別ネイティブバイナリ(`.node`ファイル)がLinux用に上書き/追加され、その後Windows側で`npm run build`すると `Cannot find module '../lightningcss.win32-x64-msvc.node'` で失敗する。package.json/package-lock.jsonには差分が出ない(node_modules内のバイナリだけが化ける)ため、`git diff`では原因が見えない。

**Why**: `/mnt/c/...`はWindowsとWSL Linuxの両OSから同じディスク上のnode_modulesを共有する。npmのoptionalDependencies解決はOS判定に基づくため、Linux側で解決が走るとWindows用バイナリの入っていた場所にLinux用が入り、クロスプラットフォームで壊れる。

**How to apply**: CodexにWSL経由でコード生成/編集をさせた後、Windows側で`npm run build`する前に**必ず `rm -rf node_modules .next && npm install` を一度実行**してから確認する。この手順を検証(deploy-verify)の標準ステップに含める。逆にCodexにWSL側でnpm install/buildまでやらせたい場合は、node_modulesをWindows/WSLで共有させず別々に保つ(そもそも`/mnt/c`上で他OSのnpmを実行しない)のが望ましいが、現状は「後でWindows側から再install」で回避している。
