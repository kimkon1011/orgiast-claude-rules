---
name: project_gemini_402_prepay_pending
description: Gemini 直API 402（前払い枯渇）は OpenRouter 代替で稼働中、入金は kim 回答待ち ask ki-20261128141943-4969
metadata:
  node_type: memory
  type: project
  originSessionId: 0cc32fd7-6028-4694-87a7-6ce07fc06d18
  modified: 2026-11-29T00:20:39.850Z
---

2026-11-29 無人確認: Gemini 直API は 402 prepayment depleted（billing streak 72）。llm-ask --provider gemini は OpenRouter へ自動代替し実呼び出し成功。grok も 403 残高切れで同様に代替。

**Why:** 入金＝支払いで kim 承認必須。11/26 に3案の ask を起票済み（未回答）。
**How to apply:** 無人で再調査・重複起票しない。kim が回答したら支払い画面を準備→入金後に lane-doctor --probe で gemini 生存を確認。関連 [[project_image_gen_lanes_down_20261120]] [[project_gemini_spend_source_gemini_cli]]
