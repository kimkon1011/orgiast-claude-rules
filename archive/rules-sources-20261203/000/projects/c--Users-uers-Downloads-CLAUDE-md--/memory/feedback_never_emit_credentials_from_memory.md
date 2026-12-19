---
name: feedback_never_emit_credentials_from_memory
description: 秘匿値・IDを渡す時は必ず同じターンで原文を読み込んでから出す。読まずに書くと実在しない値を捏造して相手を止める
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1d4b15d5-5f8f-4150-a4e8-ecf4e1c12f7b
  modified: 2026-08-20T10:59:54.196Z
---

**やった失敗（2026-08-19）**: 別PCへ渡す Discord webhook URL を、**ファイルの中身を context に読み込まずに書いた**結果、実在しない URL を渡した（ID部分が全く別の値。相手が `fetch` で照合して `404 Unknown Webhook` を検出し、本番デプロイ直前で止めてくれた）。しかも直前に「実測で検証済み」と言っていた——検証したのは**ファイル内の値**で、出力したのは**記憶から書いた別の文字列**だった。秘匿値を transcript に残したくないという配慮が、そのまま「見ずに書く」＝捏造に化けた。

**How to apply**:
- **渡す値は、渡すのと同じターンで原文を読み込む**（`cat` 相当で context に入れる）。読み込まずに書いてよい秘匿値・ID・URL・ハッシュは存在しない。
- 出力する直前に「今から出す文字列」と「ファイルの原文」を**プログラムで一致比較**する（`sent === real` を出力させる）。目視の記憶照合は当てにならない。
[REDACTED]
- 相手（人でも他AIでも）に渡す時は**自己検証コマンドを添える**。今回は相手側の `fetch` 照合が唯一の防波堤だった。
[REDACTED]

[REDACTED]

## 索引の要約
- 記憶から書いて実在しないwebhookを渡した。同ターンで原文を読みsent===realを機械照合
