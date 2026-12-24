---
name: feedback-check-main-before-delegate-stale-tool-copy
description: ~/orgiast-claude-rules の写しの挙動を見て機能不足と判断する前に nightly-repo の main 版を実行して比べる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2007bf4c-872b-4e04-9e0b-b94ecd2efcdf
  modified: 2026-11-23T18:35:52.604Z
---

~/orgiast-claude-rules は onboarding-sync が main の zip から作る写しで、古いまま残ることがある。2026-11-24、写しの triage に下書き照合が無いのを見て Codex に実装させたが、main には実装済みで、Codex の PR#2662 は kim@ の照合とテスト5件を削る後退だった（クローズ済み）。

**Why:** 写しの古さを機能の不足と取り違えると、委譲が後退の PR を生む。
**How to apply:** 委譲する前に `node ~/.claude/nightly-repo/tools/<同名>.mjs` を実行して main の挙動を確かめる。写しが古ければ `onboarding-sync.mjs --force` で再同期する（5分超かかる）。Codex の差分は削除行（特にテスト）を必ず読む。関連: [[feedback-check-existing-pr-before-delegate]] [[reference-008-repo-path-nightly-repo]]

## 索引の要約
- ~/orgiast-claude-rules が古く Codex が後退 PR#2662 を作った（2026-11-24）
