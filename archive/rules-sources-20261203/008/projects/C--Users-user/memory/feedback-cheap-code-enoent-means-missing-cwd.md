---
name: feedback-cheap-code-enoent-means-missing-cwd
description: "cheap-code の「claude CLI を起動できません: spawn …claude.exe ENOENT」は --cwd 不在が原因のことがある"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0968e47a-3993-4730-a2f4-a6d665d01b6a
  modified: 2026-11-24T02:09:06.098Z
---

cheap-code.mjs --cwd に存在しないフォルダを渡すと、Node の spawn が claude.exe のパスを名指しして ENOENT を返す（exe は実在）。2026-11-24 に deepseek レーン修復中に実測し、mkdir 後は PONG exit 0 だった。

**Why:** exe のパス切れ（VS Code 拡張の更新）と誤認すると、不要な解決ロジック修正に進んでしまう。
**How to apply:** ENOENT が出たら、まず --cwd が実在するか確認する。deepseek レーンの生存確認は `cheap-code.mjs --provider deepseek --cwd <実在フォルダ> "PONG とだけ返答"` を使う。unrecognized_model 警告は無害。[[feedback-cheap-ai-down-fix-immediately]]

## 索引の要約
- deepseek 生存確認は実在フォルダで PONG（2026-11-24）
