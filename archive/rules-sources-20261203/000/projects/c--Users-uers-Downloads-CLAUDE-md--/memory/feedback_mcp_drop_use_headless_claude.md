---
name: feedback-mcp-drop-use-headless-claude
description: セッション途中で MCP ツールが消えたら kim に再接続を頼まず claude -p の別プロセスで実行する
metadata:
  type: feedback
---

長時間セッション（特に `--resume` 後）で MCP コネクタのツールが一斉に消えることがある。このとき **kim に「コネクタを再接続して」と頼んではいけない**。claude.ai 側のコネクタは接続済みのままで、壊れているのは当該セッションが握っていた接続だけ。

**Why:** 2026-09-16 実測。Drive ツールが消えたので kim に再接続を依頼したが、kim のスクショでコネクタは「接続済み」だった。`claude mcp list` でも `claude.ai Google Drive - ✔ Connected`。kim の手作業を1回無駄にした（最上位コストの浪費）。

**How to apply:** ツールが消えたら (1) `claude mcp list` で実際の状態を確認 → Connected なら設定は無傷。(2) `claude -p "<指示>" --allowedTools "<mcp__...>" --model sonnet` を Bash から起動すれば新プロセスが自前で MCP に接続するので、そこで作業を完結させる。指示は長くなるのでファイルに書いて `"$(cat file)"` で渡す。(3) 本番DBへの書き込みなど `-p` 側で承認が要る操作は、`-p` にスクリプトだけ書かせて実行は親セッションの Bash で行う。関連: [[drive-mcp-cannot-overwrite-content]]
