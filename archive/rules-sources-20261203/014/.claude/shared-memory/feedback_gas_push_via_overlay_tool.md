---
name: feedback_gas_push_via_overlay_tool
description: 本番GASへのpushは作業ツリーから直接せず tools/gas-overlay-push.mjs 1コマンドで（Blind Apply拒否と巻き戻し事故の再発防止）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 698cdf0c-b6ac-4f6b-897f-d509da23cb4c
  modified: 2026-09-29T00:35:43.941Z
---

本番 GAS への反映は `node C:/Users/uers/Downloads/orgiast-claude-rules/tools/gas-overlay-push.mjs --project <repo> --files <変更ファイル> [--deploy <id>]` の1コマンドで行う。PowerShell で `Set-Location; clasp push -f | Select-Object; clasp deployments` のように連結しない。

**Why:** 2026-09-29 施工手順書の概要シート読取の反映時、上記連結コマンドが auto mode classifier に「Blind Apply」で拒否され、kim に手渡しになった（kim「二度と起こらないように」）。`Bash(clasp push:*)` は allow 済みだが PowerShell 連結は一致しない。さらにブース制作アプリの作業ツリーは他セッションの古い CommandQueue.js / FeedbackRelay.js を含み、直接 push すると本番を巻き戻す状態だった。

**How to apply:** GAS 変更後は必ずこのツールで「本番pull→変更ファイルだけ重ね→差分表示→push→read-back」。先に --dry-run で差分を確認してから本実行。関連: [[feedback_classifier_coexistence_bash_rules]] [[feedback_concurrent_sessions_share_worktree]]
