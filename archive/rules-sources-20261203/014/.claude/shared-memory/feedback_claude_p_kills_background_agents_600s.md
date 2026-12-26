---
name: feedback-claude-p-kills-background-agents-600s
description: headless の claude -p は、バックグラウンドのサブエージェントが600秒を超えると打ち切って exit 0 で終わる。夜間ジョブは CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 を付け、成果物の有無で成否を判定する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0331c309-dc7b-4843-9222-dc39031d7630
  modified: 2026-10-29T08:32:42.525Z
---

2026-10-29 実測: 古川さん報酬試算の夜間ジョブ（`claude -p`）が、社内マニュアル調査のサブエージェントを待っている途中で「Background tasks still running after 600s; terminating.」と出して **exit 0** で終了した。REPORT.md はできていなかった。`claude -p --resume <session-id>` で同じセッションを再開すれば、前回までの調査結果を引き継げる。

**Why:** exit 0 なので、終了コードだけを見ると成功に見える。成果物ファイルの有無で判定していなければ、失敗に気付けなかった。
**How to apply:** `~/.claude/deferred/*/run.ps1` のような無人の `claude -p` を起動するときは、`$env:CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS='0'` を付ける。指示書には「サブエージェントはフォアグラウンドで呼ぶ」と書く。成否は成果物の有無で判定する。関連: [[feedback-exit-zero-hides-nightly-batch-failure]] [[project-furukawa-contract-fee-pending]]
