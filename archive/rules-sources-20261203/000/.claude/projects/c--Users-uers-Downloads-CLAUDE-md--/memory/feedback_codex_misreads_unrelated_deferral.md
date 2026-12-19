---
name: feedback-codex-misreads-unrelated-deferral
description: Codex は memory/過去セッションの別作業の「○日まで持ち越し」を自分の作業の期限と誤読して何もせず exit 0 で終わることがある
metadata:
  node_type: memory
  type: feedback
  originSessionId: 241322e7-23e1-4e3a-a2e5-43d6ba585d9f
  modified: 2026-11-26T02:44:23.547Z
---

2026-11-26 実測: 週次ジョブの実装を codex-do で渡したら、Codex は別作業（next-session-rotate EPERM 修正）の「11/27 0:00 以降に持ち越し」を読んで「期限に達していない」と着手せず、変更0件・exit 0 で終わった。

**Why:** 終了コード0と台帳 status=ok だけでは成功に見え、監督が気付かないと作業が丸1回空振りする。

**How to apply:** codex-do の結果は必ず `git log` で新コミットの有無を見る。指示書の冒頭に「今すぐ実装する。memory 等の他作業の持ち越し期限は無関係」と書く。関連: [[feedback-codex-do-llm-ask-fabrication]]（llm-ask 経由はブラウザ等を実行せず推測を返す）。
