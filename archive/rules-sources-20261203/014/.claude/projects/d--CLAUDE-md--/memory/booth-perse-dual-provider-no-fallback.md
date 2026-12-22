---
name: booth-perse-dual-provider-no-fallback
description: ブースパースは毎回 ChatGPT と Gemini で1案ずつ出しテイスト比較、失敗時は別AIへ切り替えずその場で原因を直して失敗分だけ再生成（kim 2026-11-06）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7a72130e-8030-43be-9cc2-e62ae70b215b
  modified: 2026-11-06T04:49:19.771Z
---

ブースのパース生成（tools/booth-perse-gen.mjs）は ChatGPT（openai/gpt-5.4-image-2）と Gemini（google/gemini-3-pro-image）で各案1枚ずつ出す。生成失敗時は別プロバイダへ自動・黙って切り替えず、エラー本文から原因を直して失敗した1枚だけ作り直す。

**Why:** kim がテイストを毎回比べたい。自動切替は画風が混ざり、原因が放置される（PR #1570 の自動フォールバック案は却下、#1611 の「切替なし」方針を維持）。

**How to apply:** 提案書は各案ページに目視合格の方、付録に ChatGPT／Gemini 比較を載せる。完了報告に案×社の結果を書く。関連: [[booth-proposal-must-use-knowledge-equipment-height]]
