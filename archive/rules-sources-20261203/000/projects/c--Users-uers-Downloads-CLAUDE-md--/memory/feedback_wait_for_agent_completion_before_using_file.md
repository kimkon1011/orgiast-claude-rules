---
name: feedback-wait-for-agent-completion-before-using-file
description: バックグラウンド生成物はファイルが存在しても未完成。完了通知が来る前に使うと途中の版が確定してしまう
metadata: 
  node_type: memory
  type: feedback
  originSessionId: caf271cd-ed2b-4167-8ccc-df9221a2ad85
  modified: 2026-09-11T02:15:32.639Z
---

**サブエージェント／バックグラウンドジョブの出力ファイルは、完了通知が届くまで使わない。** ファイルが存在し、行数があり、先頭が整っていても、**まだ書き込み中の途中経過**でしかない。

[REDACTED]

**Why:** 「ファイルがある＝完成」は成立しない。書き込み中のファイルは部分的に読める。**取り返しのつかない副作用（出品・送信・デプロイ・公開）を伴う操作ほど、この推測で踏み切った時の損害が大きい。**

**How to apply:**
[REDACTED]
- 待っている間に、通知不要の作業（引き継ぎの下書き、状態の実測、重複確認）を先に済ませる。順序を入れ替えれば待ち時間は無駄にならない。
- とくに**取り消せない操作**（マキモノ出品、Discord/メール送信、デプロイ、PR マージ）の直前は、入力が確定版かを一度声に出して確認する。
- 関連: [[feedback_makimono_dedupe_misses_pending]]（出した後では戻せない）
