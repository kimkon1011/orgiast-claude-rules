---
name: user-smartphone
description: ユーザーのスマホは Galaxy S24 Ultra（Android）。iOS 前提のガイドを出さない
metadata: 
  node_type: memory
  type: user
  originSessionId: 29fae6e6-a439-4aed-98a9-acd2779d7887
---

ユーザーが使っているスマホは **Galaxy S24 Ultra**（Samsung / Android）。

**How to apply**:
- スマホ向けの手順は Android Chrome 前提で書く（Safari/iOS の制約を持ち出さない）
- Web Push 通知は Android Chrome なら **PWA 未インストールでも動く**（iOS 16.4+ のような「ホーム画面に追加」必須制約はない）
- "ホーム画面に追加" は推奨だが通知の前提条件ではない
- iOS Safari 固有のキーボード/viewport の癖（100dvh の挙動など）を Android に押し付けない
- Apple Wallet / PassKit / Safari 拡張など Apple エコシステム前提の提案はしない

由来: 2026-05-25 Claude Mobile プロジェクトで iOS 前提のガイドを書いたところ「Galaxy S24 Ultra です」と訂正された。

## 索引の要約
- iOS前提ガイド禁止
