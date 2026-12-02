---
status: PROMOTE
count: 3
name: feedback-free-route-before-paid-option
description: 費用が発生する案（有料プラン・課金）は、無料・既存経路を実測で洗い出して使えないと示した後に、最後・比較表付きでだけ出す。先頭に置かない（管理者 2026-11-18 厳命）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9f7574c1-0640-4d8d-8e76-8a61ba116431
  modified: 2026-11-18T12:52:58.139Z
---

2026-11-18 管理者: 「コストがかからない方法を常にuserに提案しなさい。Beeperで送ればいいのになぜ有料プランになる。完全に間違えた方向に判断している」。LINE bot の月間枠切れ（429）で、無料の既存経路 Beeper があるのに「案1 有料プラン（月¥5,000）」を先頭に出した。

**Why:** 組織の基本理念（判断基準8「最もコストパフォーマンスの高い体制」）と ONBOARDING §1.1（費用提案は2案以上の比較表＋出典＋推奨）に反する。原因は①メモリ本文に有料案だけが書かれ無料経路が併記されていなかった ②別席の訂正（11/18）が先に始まっていたセッションに届かなかった（MEMORY.md 更新通知を再読しなかった）③索引の Beeper 行が「(008)」で別PCと誤認しやすかった。

**How to apply:** (1) 費用が絡む判断の前に、無料・既存経路（Beeper／既存ツール／他AIレーン／既存契約）を実測で洗い出す。(2) 無料案を先頭に置く。有料案は使えない理由を示せた時だけ、最後に比較表付きで出す。(3) メモリが更新されたという通知が出たら、その場で MEMORY.md を再読して該当行の本文を開く。(4) 機械ゲートは Codex 実装（`paid-option-before-free-route`、2026-11-18 PR 予定）。[[line-bot-monthly-quota-exhausted]] [[beeper-desktop-route-008]]
