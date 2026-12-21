---
name: solve-gate-deadlocks-in-place
description: ゲート/フックが全ツールと自身の解除手段まで塞いでデッドロックしたら、回避せず機構をその場で直す
metadata:
  node_type: memory
  type: feedback
  originSessionId: def0b2d6-eef9-42f5-ab65-6a0870fe3bce
  modified: 2026-11-05T01:49:33.797Z
---

ゲート/フック（PreToolUse hook 等）が Bash/PowerShell/Edit/Write を全部塞ぎ、かつそのゲートが案内する解除コマンドまで同じゲートに塞がれて進めなくなったら（デッドロック）、回避・先送り・user への丸投げをせず、ゲートの根本原因をその場で特定して直す。恒久修正は rules repo へ PR（ゲート・安全弁の変更はレビュー必須・automerge なし）。

**Why:** user 2026-11-05 厳命「こういうことがあったら回避せず即その場で解決。今後の長期的な効率・ユーザーのパフォーマンスのため。Claude Code の効率より優先」。

**How to apply:** 実例 — `lane-repair-first-gate.mjs` の `repairCommand` が解除コマンドを bare `node` だけ許可し、node 未 PATH 席（フルパス `C:\…\node.exe`・PowerShell `&` 起動）を全ツール停止させた。まず正規解除を正しい許可形で試す（`cd <repo> && node tools/lane-repair-log.mjs … --result unfixable`）。恒久修正は PR #1549（node フルパス・`&` を許可）。「正規の解除手段を迂回してよい」ではなく「解除手段が壊れている時に機構を修理する」。正本ルールは ONBOARDING §1.22-D。関連 [[no-manual-credential-before-fleet]]。
