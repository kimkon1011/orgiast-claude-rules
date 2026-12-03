---
name: project-promotion-queue-unlabeled-output
description: promotion-queue.md が280行に膨らむのは追記バグではなく learning-ledger が137プロジェクト分をラベルなしで出すため
metadata:
  node_type: memory
  type: project
  originSessionId: 71ad3272-07f8-4425-9841-ecdbf6d74287
  modified: 2026-11-29T13:15:54.860Z
---

2026-11-29 確定。tools/learning-ledger.mjs の run()（146・150行）が ~/.claude/projects/* 全137フォルダについて「自動ロード層／掃除候補」2行をフォルダ名なしで並べる。掃除候補3件は projects/c--Users-uers-Downloads-CLAUDE-md--/memory/MEMORY.md のもの。

**Why:** 見た目が追記肥大に見え、再調査を招く。
**How to apply:** 再調査しない。修正指示書 Downloads/codex-briefs/learning-ledger-autoload-labels.md を Codex 回復後（12/2 05:27 以降）に codex-do で実行し、監督がテスト・PR。
