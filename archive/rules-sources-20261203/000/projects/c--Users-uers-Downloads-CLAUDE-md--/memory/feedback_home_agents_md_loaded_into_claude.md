---
name: feedback_home_agents_md_loaded_into_claude
description: ホーム直下 C:\Users\uers\AGENTS.md は Claude Code にも project instructions として読み込まれる。Codex 用の写しを置くと二重読込・矛盾の原因
metadata:
  node_type: memory
  type: feedback
  originSessionId: b5903437-a400-46a7-bc2f-eed56430b2cb
  modified: 2026-11-19T05:43:21.706Z
---

C:\Users\uers\AGENTS.md（ホーム直下）は Claude Code のセッションに project instructions として毎回読み込まれる。2026-11-15 に CLAUDE.md を「Claude→Codex」一括置換した写しがここに置かれ、31KB の重複＋「Codexだけで実装しない」等の意味が壊れた文が Claude に入っていた（2026-11-19 発見、backups/AGENTS.md.moved-20261119-from-home へ移動）。

**Why:** 常時ロードされるルールが長い・矛盾するほど守られなくなる（X投稿 nabetaro_agent 2026-11 の指摘と実測が一致）。Codex のグローバル指示は ~/.codex/AGENTS.md が正。
**How to apply:** ホーム直下や作業ルートに AGENTS.md を作らない。Codex 向け指示は ~/.codex/AGENTS.md へ。ルール圧縮の続きは [[next-session]] の残TODO 0（worktree wt-claude-md-slim）。CLAUDE.md の生成元は tools/onboarding-sync.mjs makeIndex（ONBOARDING.md の🔴行）＋各PCのローカル前置き。
