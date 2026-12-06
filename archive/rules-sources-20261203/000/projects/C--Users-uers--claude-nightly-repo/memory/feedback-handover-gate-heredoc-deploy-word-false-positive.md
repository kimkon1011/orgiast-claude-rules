---
name: feedback-handover-gate-heredoc-deploy-word-false-positive
description: Bash の heredoc 本文に「clasp deploy」等があると HANDOVER-DOC ゲートが本番反映と誤判定して fleet-mail 返信ごと止める
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9ca15ed1-21c4-444d-9843-d896bf5a9390
  modified: 2026-10-29T01:28:58.042Z
---

fleet-mail 返信の本文を Bash heredoc で書き、同じコマンドで `--reply` すると、本文中の「clasp deploy」「clasp push」の文字列で HANDOVER-DOC ゲート（nightly-repo に HANDOVER.md 無し）が本番反映と誤判定してブロックする（2026-10-29 実測）。

**Why:** ゲートはコマンド文字列全体を見ており、データ部分と実行部分を区別しない。
**How to apply:** 返信本文は Write ツールでファイル化し、Bash は `fleet-mail.mjs --reply <id> --body-file <file>` だけを単独実行する。HANDOVER_GATE_SKIP は使わない。auto-reply 済みのメールには [[project-fleet-mail-optin-autoreply-blocks-real-reply]] のとおり --force が要る。
