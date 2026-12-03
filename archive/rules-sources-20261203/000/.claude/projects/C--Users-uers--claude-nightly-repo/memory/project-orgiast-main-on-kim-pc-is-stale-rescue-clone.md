---
name: project-orgiast-main-on-kim-pc-is-stale-rescue-clone
description: kim-PC の ~/orgiast-main は rescue ブランチ上の 241 コミット遅れクローン。正本は ~/.claude/nightly-repo（SessionStart hook が参照）。旧版 onboarding-sync を走らせると CLAUDE.md の shared-memory 参照行が消え memory-share が旧 keyserve 口で 404 になる
metadata:
  node_type: memory
  type: project
  originSessionId: fad22b52-fa84-43e9-9513-029e1138b08d
  modified: 2026-10-15T10:53:22.192Z
---

kim-PC（DESKTOP-2D0R4LI）では `~/orgiast-main` が `rescue/sync-orgiast-main-20261009-230504` ブランチに居て main から 241 コミット遅れ、約 90 ファイルが未コミット改変（2026-10-15 実測）。settings.json の SessionStart hook が実行する正本は `~/.claude/nightly-repo/tools/onboarding-sync.mjs`。

**Why:** フリート指令は他PC向けに `~/orgiast-main/tools/onboarding-sync.mjs` を第一候補に書くが、kim-PC でそれを --force で走らせると旧版が CLAUDE.md の管理ブロックを再生成して `@~/.claude/shared-memory/MEMORY.md` 行を消し、memory-share は旧 `orgiast-keyserve.vercel.app/api/memory` を叩いて HTTP 404 になる（2026-10-11〜15 のログの 404 はすべてこれ）。新配信口 `orgiast-memoryserve.vercel.app` は kim-PC から到達でき、発信元なので skipped=871・shared-memory/ は作られない（正常）。

**How to apply:** kim-PC で onboarding-sync / memory-share を手動実行するときは必ず `~/.claude/nightly-repo` 側を使う。フリート指令が `~/orgiast-main` を指していても kim-PC では読み替える。lane-guard が Bash/PowerShell を止めるので codex-do に指示ファイルで渡す。関連: [[project-auto-session-rescue-commits-mid-edit]]
