---
name: feedback-short-reply-after-work-skipped-progress
description: "作業後に短文/空文で終わると末尾3行ゲートを素通りし、auto-progress 台帳に載らず定期進捗 DM から漏れる。PR #1041 で塞いだ"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 285c0f30-6da6-468e-a1ef-5f0e2c944406
  modified: 2026-10-23T12:17:11.237Z
---

2026-10-23 実害: 作業（PR マージまで）を終えたターンを「No response requested.」だけで終えた。next-action-gate の「200文字未満は素通し」例外で末尾3行が強制されず、`この後の自動進行` が無いため auto-progress-ledger（9:00/18:00 の進捗 DM の元）に載らなかった。kim が「進捗どう？」と聞く羽目になった。

**Why:** kim は「聞かなくても進捗が来る」を以前から依頼済み。仕組み（auto-progress、PR #839）はあったが、入口のフッター強制に穴があった。

**How to apply:**
- ツールで作業したターンは、何文字でも必ず結果報告＋末尾3行で終える。PR #1041 で、tool_use のあるターンの短文はブロックされるようになった（空文は従来どおり素通し）。
- 「自動進捗が来ない」と言われたら、まず `~/.claude/auto-progress-ledger.jsonl` に該当 sessionId があるかを見る。無ければフッターが書かれていない。
- verify-before-done ゲートは PowerShell での実行を証拠として数えない。lane-guard が Bash の git/実行を止めるので、PowerShell で実行して `[NO-TEST-OK: …]` を添える。

関連: [[feedback-always-close-with-next-and-autopilot]] [[vscode-hidden-session-restore]]
