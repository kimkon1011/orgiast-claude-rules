---
count: 2
name: feedback-codex-reset-button-is-purchase
description: ChatGPT/Codex の「即時リセットを購入」は有料・返金なし。Claude は押さず自動回復を待ち別レーンへ回す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 91ffdc15-c3e9-4a5b-ba00-57442ea3c5cb
  modified: 2026-11-17T07:11:36.223Z
---

ChatGPT（Codex アプリ）設定「使用状況と請求」の週枠リセットは「即時リセットを購入」（個人 Plus/Pro のみ・返金原則なし）で、Claude からは押さない。「今すぐ使用上限をリセット」は貯めた無料リセットを消費する場合がある。

**Why:** 支払いは取り消せない操作で 管理者 承認が必須（組織指示）。2026-11-17 管理者 から「Claude Code から押せる/管理できるか」の質問で回答済み。

**How to apply:** Codex 週枠0%時は `lane-doctor --probe` で復帰予定時刻を確認し、deepseek/openrouter 等へ回して自動回復を待つ。残量は `tools/lib/quota-windows.mjs` が Codex ログの rate_limits から読む。購入を提案するときは比較表（待つ$0／保存リセット／購入／Pro $100・$200）＋出典 help.openai.com/en/articles/20001507 を付ける。
