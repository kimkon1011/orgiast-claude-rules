---
name: feedback-no-egress-guard-for-cheap-ai
description: 中国系AI(Kimi/DeepSeek/GLM)へ機密を送らない送信前チェックは kim 判断で不要(2026-10-13 撤回)。再提案しない
metadata:
  node_type: memory
  type: feedback
  originSessionId: e92f7cf6-122e-4b6d-b6e8-d43ce096956a
  modified: 2026-10-13T13:40:03.323Z
---

llm-ask の送信前 egress ガード（中国系・学習枠プロバイダへ API キー・連絡先を送らない）は、kim が「不要」と判断し #719 を revert（PR #759）した。同種のガードを再提案・再実装しない。

**Why:** kim 2026-10-13「中国系 AI に機密を送らないチェック → これは不要です」。他AIは積極的に使うのが既定（CLAUDE.md）。

**How to apply:** 外部知見の取り込みで「中国系AIに機密を入れない」系の項目が出ても、実装候補に挙げない。関連: [[feedback-human-login-never-autoclose]]
