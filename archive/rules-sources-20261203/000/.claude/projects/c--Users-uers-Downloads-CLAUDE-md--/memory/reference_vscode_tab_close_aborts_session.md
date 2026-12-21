---
name: reference-vscode-tab-close-aborts-session
description: VS Code 拡張で Claude Code のタブを閉じると、実行中の応答・ツール実行は中断される（バックグラウンド続行しない）
metadata:
  node_type: memory
  type: reference
  originSessionId: 57a85259-79aa-4874-b939-9baeddbaa182
  modified: 2026-11-19T00:38:43.313Z
---

VS Code 拡張（anthropic.claude-code 2.1.327 で実コード確認、2026-11-19）では、チャットタブ（webview パネル）を閉じると
`onDidDispose → retireComms → shutdown()` が呼ばれ、`abortControllers` を全て abort、`closeAllChannels()` でセッションのプロセスを閉じる。
→ 指示を送ってすぐタブを閉じると作業は止まる。履歴は残るのでサイドバーから開き直して「続けて」で再開は可能。
- 別タブに切り替える・ウィンドウを最小化するだけなら `onDidChangeViewState`（表示状態の通知）だけで止まらない。
- 2026-11-16 に「閉じても続行する」と未検証で答えて誤っていた。拡張の挙動は一般知識で答えず、extension.js を grep して確認する。[[feedback-prove-necessity-before-asking-user]]
