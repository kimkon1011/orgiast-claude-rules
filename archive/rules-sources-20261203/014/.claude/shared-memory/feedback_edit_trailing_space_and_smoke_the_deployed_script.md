---
name: feedback-edit-trailing-space-and-smoke-the-deployed-script
description: Edit の old/new 末尾の空白は落ちることがある。予約ジョブは修正後に「配置したスクリプト本体」を確認用入力で実行し、完了チェックは exit=0 だけを成功にする
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3088a590-375b-4bb6-ba26-2690e25f812d
  modified: 2026-10-29T01:51:21.003Z
---

2026-10-29 実害: 夜間の単発 Opus ジョブで、Edit で `--model opus ` → `--model claude-opus-5-5 ` と末尾空白込みで置換した。空白が落ちて `claude-opus-5-5--permission-mode` という存在しないモデル名になり、0:32 起動から5分で失敗した。試験起動はスクリプトではなく手打ちのコマンドで行ったため、この不具合を見逃した。完了チェックも「end 行があれば成功」だったので、失敗しても成功扱いになる状態だった。

**Why:** 試験したのが本物の配置物ではなかった。成功条件も緩く、失敗を検知できなかった。

**How to apply:**
- コマンドライン引数を Edit で直すときは、末尾の空白に頼らず前後の単語まで含めて置換する。引数は配列で組み立てる（PowerShell の `@args` スプラット）。
- 予約ジョブは、修正のたびに配置したスクリプト本体を `-PromptFile <確認用> -MaxTurns 2 -NoNotify` の形で実行して確かめる。
- 完了通知と完了チェックは終了コードで分ける。`exit=0` だけを成功とし、失敗時は失敗の通知を出す。

関連: [[feedback_exit_zero_hides_nightly_batch_failure]]
