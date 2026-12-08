---
name: platform_pnpm_symlinks_msys_paths_break_windows_node
description: "pnpm の node_modules symlink が MSYS 形式 /c/Users/... を指していて Windows の node から解決できず MODULE_NOT_FOUND になる。症状・診断・復旧手順。"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 12102b1d-7f2c-45e4-8e11-211f18c0e3a7
  modified: 2026-09-11T02:22:23.544Z
---

# pnpm symlink が `/c/...` を指すと Windows node が壊れる（aujust-sales-automation・2026-09-01 実測）

**症状**: `node_modules/.bin` が空、`Cannot find module 'node-fetch'` 等の MODULE_NOT_FOUND（パッケージ自体は `.pnpm/` に存在）。`pnpm install` は「Already up to date」と言う。

**診断**: `ls -la node_modules/.pnpm/<pkg>/node_modules/<dep>` の link 先が `/c/Users/...`（MSYS/git-bash 形式）。git-bash 側の pnpm で install したため。Windows の node.exe はこのパスを解決できない。

**復旧**: PowerShell で `Remove-Item -Recurse -Force node_modules; pnpm install`。`ERR_PNPM_IGNORED_BUILDS`（esbuild 等）で exit 1 になっても link は張られており tsx は動く。

**Why**: Codex（WSL/git-bash 側）が「tsc exit 0・テスト pass」と報告しても、Windows 側では走らない状態だった。他エージェントの検証申告は自分の環境で再実行して確かめる（→ [[feedback_fallback_executor_report_is_unverified]]）。

**How to apply**: `tsx` は `node node_modules/tsx/dist/cli.mjs <file>`、tsc は `node node_modules/typescript/bin/tsc --noEmit` で bin shim を経由せず呼ぶと環境差に強い。
