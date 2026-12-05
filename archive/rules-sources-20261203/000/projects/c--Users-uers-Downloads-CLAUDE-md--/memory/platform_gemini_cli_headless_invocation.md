---
name: platform-gemini-cli-headless-invocation
description: Gemini CLI をヘッドレスで Web検索付きリサーチに使う時の4つの罠（MCP改行切れ・@file範囲・APIキー・trust）と動く呼び方
metadata:
  type: feedback
---

[REDACTED]

```
[REDACTED]
gemini -m gemini-3.1-pro-preview --approval-mode yolo < prompt.md > out.md 2> err.log
```

[REDACTED]

**How to apply:** 調査は prompt を .md に書き、上記コマンドを `run_in_background` で3本並列。exit=0 でも out が 0 byte なら err.log を見る。[[feedback-codex-prompt-via-file]] と同じ「argv/TTY を通さない」原則。
