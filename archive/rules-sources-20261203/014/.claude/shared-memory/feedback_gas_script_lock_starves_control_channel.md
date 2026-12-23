---
name: feedback-gas-script-lock-starves-control-channel
description: GASで長時間 script lock を持つ処理と別トリガーが同じロックを取ると、Claudeの操作経路(コマンドキュー)が飢えて操作不能になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 45dabc0f-a248-423b-a2a5-192ed6f3d889
  modified: 2026-08-21T05:53:48.233Z
---

`LockService.getScriptLock()` は**スクリプト全体で 1 個**。コマンドキュー (`processCommandQueue`) は
1 実行の間ずっとこのロックを保持する（重いコマンドだと数分）。ここに毎分トリガーの別ワーカーを
足して同じ script lock を取らせると、両者が奪い合って **Claude 側の唯一の操作経路が毎分 skip され、
操作不能に見える**（2026-08-21 ブース制作アプリのジョブキュー導入で実際に詰まった）。

**Why**: ロックは公平ではないので、`tryLock(0)` 側（コマンドキュー）が繰り返し負ける。
症状は「cmd_*.json は trash されているのに result_*.txt が出ない」= 実行されたのか死んだのか区別できない。

**How to apply**:
- 新しい毎分ワーカーを足すときは `LockService.getDocumentLock()`（bound script なら使える）等に分離し、
  **操作経路の script lock を絶対に触らせない**
- ロックは「短く取って離す」。claim(状態を実行中に書く)だけロックし、**本処理はロック外**で回す
- 併せて: コマンドキューは 1 実行でフォルダ内の全 cmd を拾う。**重いコマンドを複数同時に投げると
  6 分制限に届いて後続の result が出ない**。重い操作は 1 件ずつ投げる
- 「結果が出ない」を timeout と決めつけない。Drive 検索のインデックス遅延で見えないことがある
  （`title contains` が空でも、フォルダを createdTime 降順で listing すると出てくる）

[[feedback-execute-verify-before-done]] / [[project-booth-exec-panel-percase]]

## 索引の要約
- 別トリガーは document lock に分離
