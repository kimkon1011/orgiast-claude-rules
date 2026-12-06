---
name: feedback-usage-credit-toggle-causes-overage-billing
description: Console組織設定「使用量」の「使用クレジットをオンにする」ONだと、レート制限超過後も従量課金で使い続ける。100%到達で止めたい場合はOFF。2026-09-08にkimがOFF済み
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 64c7d661-3151-4daf-a649-3a8d1868819a
  modified: 2026-09-08T13:38:24.757Z
---

Console(claude.ai組織設定) → 使用量ページの「使用クレジットをオンにする」トグルは、「ユーザーはレート制限を超えた後、従量課金制でClaudeを使用できます」という設定。ONだと個人のspend上限(例: kim@orgiast.jp $50)に達しても止まらず課金が伸び続ける。2026-09-08時点で$49.61/$50(99.2%)まで到達していたのはこれが原因。

**Why**: kimが「使用量が一気に増えた」と気づいた原因調査で判明。ユーザーごとの利用上限($50等)は「ここまでで停止」ではなく「ここから先も従量課金で使える」トグルとセットで運用されていた。

**How to apply**:
1. コスト超過・急増の相談が来たら、まずConsole → 組織 → 使用量 の「使用クレジットをオンにする」の状態を確認する([[feedback_cost_monitor_overstates_use_console_billing]]で正本はconsole.anthropic.com側と確認済み)。
2. 100%到達で完全に止めたい場合はこのトグルをOFF(2026-09-08にkimがOFF済み)。OFF後はレート制限到達時に追加課金されず停止する。
3. このトグルはブラウザUI操作のみでAPI/CLIから変更不可。設定変更はuser自身のクリックが必要(手渡し)。
4. 週間レート制限(Claude Codeアプリの「使用量」パネル、73%/68%等の表示)とConsole側の月額spend上限は別物。急増の原因調査では両方を混同しないこと。
