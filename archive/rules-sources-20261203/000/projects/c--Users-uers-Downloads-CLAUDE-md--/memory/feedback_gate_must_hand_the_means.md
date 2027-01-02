---
name: feedback-gate-must-hand-the-means
description: 止めるゲート(hook)は「通る手段」を全PCに配ってから有効化する。止めるだけのゲートは開発を止めるだけで無意味
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0b72ebc7-c9a6-4e9c-ad7c-71e46ee02867
  modified: 2026-10-09T15:41:45.843Z
---

止めるゲートを作るときは、止められた人がその場で通れる手段（必要な値・リンク完成形・取得コマンド）を、全メンバーPCに配布してから有効にする（kim 2026-10-09「渡さず開発を停めるだけやったら意味なくない？」）。

[REDACTED]

[REDACTED]

[REDACTED]

**How to apply:** 新しい deny ゲートを出す前に、①通る手段が kim 以外の PC でも手に入るか、②推奨する導入方法そのものでゲートを通れるか（回帰テスト）、③読取系のコマンドを誤検知しないか、を確認する。拒否メッセージには「kim に聞け」ではなく、完成形か取得コマンドを出す。Vercel の 403 は、認証切れの前に `--scope` の付け忘れを疑う。関連: [[project_feedback_gas_package]]
